# purge-storage

Xoá file mồ côi trong bucket `link-thumbs` (chỉ bucket này, hằng số cứng; không đụng `brand-assets`).

- `POST` duy nhất; header `x-purge-secret` so sánh constant-time với secret `PURGE_SECRET` (thiếu secret -> 500 `not configured`).
- Dùng service role; lặp `rpc('purge_storage_candidates', {p_bucket:'link-thumbs', p_limit:100})` -> `storage.remove`, tối đa 50 lô, dừng khi hết.
- `?dryRun=1`: chỉ trả tên ứng viên của lô đầu, không xoá.
- Trả `{deleted, batches, dryRun}`. Log chỉ có số lượng.

```bash
npx supabase secrets set PURGE_SECRET=$(openssl rand -hex 24)
npx supabase functions deploy purge-storage --no-verify-jwt
curl -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/purge-storage?dryRun=1" -H "x-purge-secret: <PURGE_SECRET>"
```
