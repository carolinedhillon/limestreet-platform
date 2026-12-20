# Synthetic premium runs

The Finance Data Platform can initiate explicitly enabled synthetic premium runs through the existing control API. The browser does not receive Databricks credentials. Editors use `business:write`; readers can see run status. The server accepts a bounded count, generates only synthetic rows, writes a uniquely named file to the approved premium landing directory, and requests a non-full refresh of the life-insurance pipeline. It verifies the target pipeline configuration before writing. Oracle and journal operations are out of scope.

Runs and actor-attributed events are persisted in PostgreSQL. An advisory lock and a unique active-run constraint prevent overlapping runs across API instances. If the server stops monitoring or a remote write has an uncertain outcome, further runs are blocked until an editor confirms an independent Databricks review. No automatic retry is attempted. Console data and counts are observations; pipeline completion does not prove a batch-specific Gold financial reconciliation.

The feature is off unless `FDP_SYNTHETIC_RUNS_ENABLED=true`. It is intended for an approved test workspace, where starting the pipeline can also process other files in the shared landing area. Production use requires separate authorization, isolation and operational review.
