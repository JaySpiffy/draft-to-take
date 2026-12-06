## Summary

- What changed?
- Why was this needed?

## Testing

- [ ] Relevant backend tests run in Docker
- [ ] Relevant manual smoke flow checked
- [ ] Docs updated if behavior/setup changed

List the exact checks you ran:

```text
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml exec backend python3 -m pytest -q tests/backend
cd tests/frontend && npm.cmd run unit
```

## UI Notes

- [ ] No UI changes
- [ ] UI changed and screenshots are attached
- [ ] Frontend bundle/version bump included if needed

## Risk / Follow-Up

- Any known caveats?
- Any follow-up work still worth doing?
