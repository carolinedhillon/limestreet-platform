#!/usr/bin/env bash
set -euo pipefail

: "${AZURE_STAGING_REGISTRY:?}" "${AZURE_STAGING_RESOURCE_GROUP:?}" "${AZURE_STAGING_APP:?}" "${AZURE_SUBSCRIPTION_ID:?}" "${AZURE_TENANT_ID:?}"
: "${GITHUB_SHA:?}" "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}" "${GITHUB_REPOSITORY:?}" "${GITHUB_REF:?}"
[[ "$GITHUB_REF" == refs/heads/sprint-1/foundation ]]
[[ "$AZURE_STAGING_REGISTRY" =~ ^[a-z0-9]{5,50}$ ]]
[[ "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ ]]

latest=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/sprint-1/foundation" --jq '.object.sha')
if [[ "$latest" != "$GITHUB_SHA" ]]; then
  echo "This commit has been superseded. Leaving staging at its current revision."
  exit 0
fi

registry="$AZURE_STAGING_REGISTRY.azurecr.io"
tag="$registry/platform:$GITHUB_SHA"
# Exchange against the existing registry without needing ARM registry-read rights.
token=$(az account get-access-token --resource https://containerregistry.azure.net --query accessToken -o tsv)
printf '%s' "$token" |
  curl -fsS --max-time 30 --data-urlencode 'grant_type=access_token' --data-urlencode "service=$registry" \
    --data-urlencode "tenant=$AZURE_TENANT_ID" --data-urlencode 'access_token@-' "https://$registry/oauth2/exchange" |
  jq -er '.refresh_token' | docker login "$registry" --username 00000000-0000-0000-0000-000000000000 --password-stdin
unset token
docker tag "limestreet-platform:$GITHUB_SHA" "$tag"
docker push "$tag"
digest=$(docker buildx imagetools inspect "$tag" --format '{{json .Manifest.Digest}}' | jq -er '.')
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
image="$registry/platform@$digest"

latest=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/sprint-1/foundation" --jq '.object.sha')
if [[ "$latest" != "$GITHUB_SHA" ]]; then
  echo "A newer commit arrived while uploading. Leaving staging at its current revision."
  exit 0
fi

suffix="c${GITHUB_SHA:0:12}-r$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
revision="$AZURE_STAGING_APP--$suffix"
endpoint="https://management.azure.com/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/$AZURE_STAGING_RESOURCE_GROUP/providers/Microsoft.App/containerApps/$AZURE_STAGING_APP?api-version=2025-07-01"
payload=$(mktemp)
trap 'rm -f "$payload"' EXIT
umask 077
az rest --method get --url "$endpoint" --query properties.template -o json |
  jq -e --arg image "$image" --arg suffix "$suffix" '
    if ([.containers[] | select(.name == "platform")] | length) != 1 then
      error("Expected exactly one platform container")
    else
      .revisionSuffix = $suffix |
      (.containers[] | select(.name == "platform") | .image) = $image |
      {properties:{template:.}}
    end
  ' > "$payload"
az rest --method patch --url "$endpoint" --body "@$payload" --only-show-errors -o none

for attempt in {1..45}; do
  state=$(az rest --method get --url "$endpoint" -o json     --query '{ready:properties.latestReadyRevisionName,host:properties.configuration.ingress.fqdn,state:properties.provisioningState}')
  if [[ $(jq -r '.state' <<< "$state") == Failed ]]; then
    echo "Azure reported a failed revision: $revision" >&2
    exit 1
  fi
  if [[ $(jq -r '.ready' <<< "$state") == "$revision" ]]; then
    origin="https://$(jq -er '.host' <<< "$state")"
    if curl -fsS --max-time 10 "$origin/api/v1/health" | jq -e '.status == "ok" and .mode == "oidc"' >/dev/null &&
       [[ $(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$origin/api/v1/releases") == 401 ]]; then
      printf '### Azure staging\n\n- Revision: `%s`\n- Image: `%s`\n- [Open the Hub](%s/)\n' \
        "$revision" "$image" "$origin" >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
      exit 0
    fi
  fi
  sleep 8
done
echo "Timed out verifying Azure staging revision: $revision" >&2
exit 1
