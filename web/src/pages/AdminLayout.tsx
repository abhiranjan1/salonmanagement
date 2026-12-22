import { Link, Outlet, useParams } from "react-router-dom";

/** Simple nav shell wrapping every /admin/:tenantId/* page. */
export default function AdminLayout() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const linkStyle = { marginRight: 16 };
  return (
    <div style={{ fontFamily: "sans-serif" }}>
      <nav style={{ padding: 16, borderBottom: "1px solid #eee", display: "flex" }}>
        <Link style={linkStyle} to={`/admin/${tenantId}`}>Calendar</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/branches`}>Branches</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/services`}>Services</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/staff`}>Staff</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/products`}>Inventory</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/promotions`}>Promotions</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/packages`}>Packages</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/memberships`}>Memberships</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/gift-cards`}>Gift cards</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/reports`}>Reports</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/reviews`}>Reviews</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/payments`}>Payments</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/audit-log`}>Audit log</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/notification-settings`}>Notification settings</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/marketing`}>Marketing</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/billing`}>Billing</Link>
        <Link style={linkStyle} to={`/admin/${tenantId}/checkout`}>Checkout</Link>
      </nav>
      <Outlet />
    </div>
  );
}
