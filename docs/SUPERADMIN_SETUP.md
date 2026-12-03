# Super Admin setup

1. In `backend/.env`, set `MONGO_URI`, `JWT_SECRET`, `SUPERADMIN_NAME`,
   `SUPERADMIN_EMAIL`, and `SUPERADMIN_PASSWORD`. Use a unique password with
   10-72 characters, including uppercase, lowercase, a number, and a symbol.
   Do not commit the `.env` file.
2. From the `backend` directory, create the first platform account:

   ```sh
   npm run seed:superadmin
   ```

   The seed hashes the password and requires a password change at first login.
   To reset the password for that existing Super Admin and require another
   change, explicitly run `npm run seed:superadmin -- --reset-password`.
3. Open `http://localhost:5173/platform/login`.
4. Sign in with `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD`.
5. On first login, enter the current password and choose a new password with
   10-72 characters, including uppercase, lowercase, a number, and a symbol.
   You will then be redirected to the platform dashboard.

Platform credentials are separate from school-user credentials. Tenant
accounts cannot sign in through the platform login page.
