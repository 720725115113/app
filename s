Select environment

Production

Previews

JWT_SECRET
my-super-app-jwt-secret-key-2026-998877

ADMIN_SECRET
my-admin-console-password-2026-112233




Option B: Variables & Secrets (R2_1_*) — Git Push Pannalum Overwrite Aagathu (Best!)
Cloudflare Dashboard → R2 Object Storage → Manage R2 API Tokens → Create API Token:
Permissions: Object Read & Write
Save the Account ID, Access Key ID, and Secret Access Key.
Unga Worker → Settings → Variables and Secrets → + Add panni indha 4 values add pannunga:
R2_1_ACCOUNT_ID (Type: Text or Secret) → unga Account ID
R2_1_BUCKET_NAME (Type: Text or Secret) → superapp-r2-01
R2_1_ACCESS_KEY_ID (Type: Secret) → Access Key ID
R2_1_SECRET_ACCESS_KEY (Type: Secret) → Secret Access Key
Deploy click pannunga.