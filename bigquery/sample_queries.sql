-- Sample BigQuery SQL for the exported `payments` / `appointments` data —
-- Section 16 of the requirements doc ("BigQuery export for reporting at
-- scale"). These run against the `_latest` views the firestore-bigquery-export
-- extension builds automatically (one row per document, current state only —
-- as opposed to the raw changelog table, which has one row per write).
--
-- Replace `your_project.salon_analytics` with your actual project/dataset.
-- These are the upgrade path for ReportsDashboard.tsx once a tenant's ticket
-- volume outgrows cheap, ad-hoc Firestore queries (its own comment documents
-- this as the intended migration point) — the dashboard itself doesn't call
-- BigQuery today, so wiring a "beyond Firestore" reports view into the web
-- app is a follow-up, not something this file does on its own.

-- 1. Monthly revenue by tenant, trailing 12 months.
SELECT
  JSON_VALUE(data, '$.tenantId') AS tenant_id,
  FORMAT_TIMESTAMP('%Y-%m', TIMESTAMP_MICROS(CAST(JSON_VALUE(data, '$.createdAt._seconds') AS INT64) * 1000000)) AS month,
  SUM(CAST(JSON_VALUE(data, '$.total') AS FLOAT64)) AS revenue,
  COUNT(*) AS ticket_count
FROM `your_project.salon_analytics.payments_raw_latest`
WHERE JSON_VALUE(data, '$.status') = 'succeeded'
  AND TIMESTAMP_MICROS(CAST(JSON_VALUE(data, '$.createdAt._seconds') AS INT64) * 1000000)
      >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 12 MONTH)
GROUP BY tenant_id, month
ORDER BY tenant_id, month;

-- 2. Staff leaderboard, all-time (no 500-ticket cap, unlike the live
--    Firestore query in ReportsDashboard.tsx).
SELECT
  JSON_VALUE(data, '$.tenantId') AS tenant_id,
  JSON_VALUE(data, '$.staffId') AS staff_id,
  SUM(CAST(JSON_VALUE(data, '$.total') AS FLOAT64)) AS revenue,
  COUNT(*) AS ticket_count
FROM `your_project.salon_analytics.payments_raw_latest`
WHERE JSON_VALUE(data, '$.status') = 'succeeded'
GROUP BY tenant_id, staff_id
ORDER BY tenant_id, revenue DESC;

-- 3. No-show / cancellation rate by tenant, trailing 90 days.
SELECT
  JSON_VALUE(data, '$.tenantId') AS tenant_id,
  COUNTIF(JSON_VALUE(data, '$.status') = 'no_show') AS no_shows,
  COUNTIF(JSON_VALUE(data, '$.status') = 'cancelled') AS cancellations,
  COUNT(*) AS total_appointments,
  SAFE_DIVIDE(
    COUNTIF(JSON_VALUE(data, '$.status') IN ('no_show', 'cancelled')),
    COUNT(*)
  ) AS no_show_or_cancel_rate
FROM `your_project.salon_analytics.appointments_raw_latest`
WHERE TIMESTAMP_MICROS(CAST(JSON_VALUE(data, '$.startTime._seconds') AS INT64) * 1000000)
      >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 90 DAY)
GROUP BY tenant_id
ORDER BY no_show_or_cancel_rate DESC;

-- 4. Customer lifetime value (all-time spend per customer per tenant).
SELECT
  JSON_VALUE(data, '$.tenantId') AS tenant_id,
  JSON_VALUE(data, '$.customerId') AS customer_id,
  SUM(CAST(JSON_VALUE(data, '$.total') AS FLOAT64)) AS lifetime_value,
  COUNT(*) AS visit_count
FROM `your_project.salon_analytics.payments_raw_latest`
WHERE JSON_VALUE(data, '$.status') = 'succeeded'
GROUP BY tenant_id, customer_id
ORDER BY tenant_id, lifetime_value DESC;
