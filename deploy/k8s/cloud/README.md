# Kubernetes / GCP

Our GCP service is a **managed database**: a MongoDB Atlas cluster hosted on Google Cloud,
which stores the admin moderation log. The application itself runs in the local Kubernetes
cluster (`../local`) and connects to Atlas with `MONGODB_URI`, which comes from the
`la-librairie-secrets` Secret (see `../local/secrets.env.example`).

Nothing else needs to be applied here: Atlas is set up in its web console. Setup steps,
the cluster's provider and region, and how to check it works are in `deploy/deploy.txt`.