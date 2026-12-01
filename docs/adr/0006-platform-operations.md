# ADR 0006 — Platform operations cockpit

The Hub uses the existing public API liveness endpoint so operators can see when the API stops responding. Keep liveness lightweight and independent of downstream services. The same-origin read-only operations endpoint requires the existing catalogue read grant and returns bounded registry and release pointer checks. A failed downstream check leaves liveness intact and reports the affected dependency as unavailable. Deployments without a release storage adapter report it as disabled.

Release packages carry a build timestamp and checkout provenance captured during packaging. A runtime can supply an explicit revision and deployment timestamp through platform-neutral environment settings. Local runs show the startup checkout and the API process start time. Application publishing uses the reference app's separate release pointer. The cockpit presents these records independently and does not require a cloud or GitHub control plane to load.
