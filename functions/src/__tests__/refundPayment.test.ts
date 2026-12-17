import { HttpsError } from "firebase-functions/v2/https";
import { computeRefundPlan } from "../payments/refundPayment";

describe("computeRefundPlan", () => {
  it("defaults to a full refund of whatever remains when no amount is given", () => {
    const plan = computeRefundPlan({ ticketTotal: 100, alreadyRefunded: 0 });
    expect(plan.refundAmount).toBe(100);
    expect(plan.isFullRefund).toBe(true);
    expect(plan.newStatus).toBe("refunded");
    expect(plan.remaining).toBe(100);
  });

  it("supports a partial refund, leaving the ticket partially_refunded", () => {
    const plan = computeRefundPlan({ ticketTotal: 100, alreadyRefunded: 0, requestedAmount: 40 });
    expect(plan.refundAmount).toBe(40);
    expect(plan.newRefundedTotal).toBe(40);
    expect(plan.isFullRefund).toBe(false);
    expect(plan.newStatus).toBe("partially_refunded");
  });

  it("accumulates across multiple partial refunds until the ticket is fully refunded", () => {
    const first = computeRefundPlan({ ticketTotal: 100, alreadyRefunded: 0, requestedAmount: 40 });
    const second = computeRefundPlan({
      ticketTotal: 100,
      alreadyRefunded: first.newRefundedTotal,
      requestedAmount: 60,
    });
    expect(second.newRefundedTotal).toBe(100);
    expect(second.isFullRefund).toBe(true);
    expect(second.newStatus).toBe("refunded");
  });

  it("claws back loyalty points proportionally to the refunded fraction", () => {
    const plan = computeRefundPlan({
      ticketTotal: 100,
      alreadyRefunded: 0,
      requestedAmount: 25,
      pointsEarned: 40,
    });
    expect(plan.pointsToClaw).toBe(10); // 25% of 40, floored
  });

  it("rejects a refund amount greater than what's remaining", () => {
    expect(() =>
      computeRefundPlan({ ticketTotal: 100, alreadyRefunded: 0, requestedAmount: 150 })
    ).toThrow(HttpsError);
  });

  it("rejects a zero or negative refund amount", () => {
    expect(() =>
      computeRefundPlan({ ticketTotal: 100, alreadyRefunded: 0, requestedAmount: 0 })
    ).toThrow(HttpsError);
    expect(() =>
      computeRefundPlan({ ticketTotal: 100, alreadyRefunded: 0, requestedAmount: -5 })
    ).toThrow(HttpsError);
  });

  it("rejects refunding a ticket that's already fully refunded", () => {
    expect(() => computeRefundPlan({ ticketTotal: 100, alreadyRefunded: 100 })).toThrow(HttpsError);
  });

  it("tolerates floating point remainders (e.g. three equal partial refunds of a non-round total)", () => {
    const total = 100;
    let refunded = 0;
    for (let i = 0; i < 3; i++) {
      const plan = computeRefundPlan({ ticketTotal: total, alreadyRefunded: refunded, requestedAmount: total / 3 });
      refunded = plan.newRefundedTotal;
    }
    // Last refund should close it out even though 3 * (100/3) rounds to 99.99ish.
    const finalPlan = computeRefundPlan({ ticketTotal: total, alreadyRefunded: refunded });
    expect(finalPlan.refundAmount).toBeLessThan(0.1);
  });
});
