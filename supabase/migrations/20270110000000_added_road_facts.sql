-- Scores now carry the nearest town, traffic and the OpenStreetMap way, which a
-- road's page shows (plan 134). Score the added roads again to fill them in.
-- Push the code first: the hourly score job runs from main. Until that job
-- runs, these roads are off the driver's list. Their rep is only ever paid once.
update public.road_scores set status = 'queued', requested_by = null, requested_at = now(), attempts = 0, started_at = null
where status = 'done' and not (details ? 'near') and private.is_added_road(spot_id);
