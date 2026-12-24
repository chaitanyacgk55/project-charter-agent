# Deployer image for the HDI container content (CHARTER_AUDIT + AGENT_AUDIT_LOG).
# Built in-cluster by k8s/build/kaniko-db.yaml with --context-sub-path=db, so the
# build context root is this db/ folder. Run once as a Job (k8s/hdi-deploy-job.yaml):
# it connects to the shared growActive-tools-hdi container and deploys/updates the
# tables, then exits.
#
# node:20-slim (glibc) — @sap/hdi-deploy and its deps run cleanly here.
FROM node:20-slim
WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

# HDI content: src/ (.hdiconfig, .hdinamespace, *.hdbtable). Dotfiles included.
COPY . ./

# Run from the MODULE ROOT (/app): @sap/hdi-deploy deploys the `src/` subfolder
# and ignores files directly in the working dir. The hdi-deploy-job overrides this
# CMD to first build VCAP_SERVICES from the binding, and passes --no-auto-undeploy
# so OTHER growActive tools' tables in the SHARED container are never removed.
CMD ["sh", "-c", "cd /app && exec node /app/node_modules/@sap/hdi-deploy/deploy.js --no-auto-undeploy"]
