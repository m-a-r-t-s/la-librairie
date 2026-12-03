# Kubernetes

| Folder | What |
|---|---|
| `local/` | minikube: shared pieces (namespace, ConfigMap, database) and one file per service |
| `templates/service.yaml` | Copy this to add a service (Deployment + ClusterIP Service) |
| `cloud/` | GCP (later) |

Only the frontend is exposed outside the cluster (NodePort); everything else is ClusterIP.

## Run on minikube (from the repo root)

```
minikube start
kubectl apply -f deploy/k8s/local/00-namespace.yaml

# Secret: copy the example once, fill it in (git-ignored), then create it
cp deploy/k8s/local/secrets.env.example deploy/k8s/local/secrets.env
kubectl create secret generic la-librairie-secrets -n la-librairie --from-env-file=deploy/k8s/local/secrets.env

# Database init scripts (schema + sample data) as a ConfigMap
kubectl create configmap db-init -n la-librairie --from-file=data/init/

# Images, built inside minikube (one line per service that has a manifest)
minikube image build -t la-librairie/frontend:dev code/frontend
minikube image build -t la-librairie/monolith:dev code/backend/monolith
minikube image build -t la-librairie/graphql-service:dev code/backend/services/graphql-service
minikube image build -t la-librairie/gateway:dev code/backend/gateway
minikube image build -t la-librairie/catalog-service:dev code/backend/services/catalog-service
minikube image build -t la-librairie/metrics-service:dev code/backend/services/metrics-service
minikube image build -t la-librairie/reading-stats-service:dev code/backend/services/reading-stats-service
minikube image build -t la-librairie/recommendation-service:dev code/backend/services/recommendation-service
minikube image build -t la-librairie/ai-service:dev code/backend/services/ai-service

# Everything else
kubectl apply -f deploy/k8s/local/
kubectl get pods -n la-librairie -w          # wait until all are Running and READY 1/1 (Ctrl+C)
```

Open the app: `minikube service frontend -n la-librairie` (opens the browser), or go to
`http://<minikube ip>:30081` (`minikube ip` prints the address). Log in as `reader1` / `reader1-password`.

Useful:

```
kubectl get all -n la-librairie
kubectl describe pod -l app=db -n la-librairie        # Events explain most problems
kubectl logs -l app=monolith -n la-librairie
kubectl port-forward -n la-librairie service/monolith 3000:3000   # test a ClusterIP service from your Mac
```

After changing a service's code: rebuild its image with `minikube image build …`, then
`kubectl rollout restart deployment/<name> -n la-librairie`.

To change a secret: `kubectl delete secret la-librairie-secrets -n la-librairie` and create it again.

To remove everything (including the database volume): `kubectl delete namespace la-librairie`.

## Adding your service

1. `cp deploy/k8s/templates/service.yaml deploy/k8s/local/20-<service-name>.yaml`
2. Replace every `SERVICE-NAME`, and check each `TODO` (secrets it needs, health path, replicas).
3. Add its `minikube image build` line above, then `kubectl apply -f deploy/k8s/local/20-<service-name>.yaml`.
