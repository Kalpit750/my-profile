# Vasuki NFC Unified Website

Runnable local preview built with Node.js, SQLite and the existing Vasuki storefront styles. Use Node.js 22.13 or later. Node.js 24 is recommended for this workspace.

## Start on Windows

Extract the archive, open PowerShell in the `unified-vasuki` folder, and run:

```powershell
npm.cmd ci
npm.cmd start
```

Open http://127.0.0.1:4173 and select **Sign up** in the navigation. Use **Log in** for an existing account. Mobile navigation opens with the **Menu** button. The theme follows the selected preference across pages. The SQLite workspace is created in `data/workspace.sqlite`. Keep this file when updating the preview.

## Main workflows

| Area | Flow |
| --- | --- |
| NFC store | Browse products, change cart quantities, attach print artwork, request COD, and view or print receipts. Bulk prices and minimum quantities are applied on the server. Orders below ₹1,000 show a delivery charge to be confirmed. |
| Profile Manager | Edit and publish a digital profile, set contact visibility, claim an issued activation code, use the sample premium theme trial, share a QR, and write the profile URL on compatible NFC browsers. Connection invitations require acceptance. Signing in again ends the previous session. |
| Restaurant & Café | Edit the floor plan and menu, manage sold-out items and add-ons, take dine-in and takeaway orders, use kitchen tickets, and record received payments. Invite service or kitchen staff using one-time access codes. |
| Customer menu | Open **Customer menu & QR** from the restaurant workspace. Download a general or table-specific QR. A customer order goes to the shared kitchen queue, and its tracking page shows current status. |

## Store operator and activation codes

To enable the operator workspace on a fresh preview, set a private setup code before creating the configured email account. Enter the same setup code in the registration form once. Use **Account → Store orders** to confirm shipping charges and fulfilment status. The operator also sees **Issue activation code** in Profile Manager.

```powershell
$env:VASUKI_ADMIN_EMAIL = 'your-email@example.com'
$setupCode = Read-Host 'Choose a private setup code' -AsSecureString
$env:VASUKI_OPERATOR_SETUP_CODE = [System.Net.NetworkCredential]::new('', $setupCode).Password
Remove-Variable setupCode
npm.cmd start
```

The account uses its own password for later sign-ins.

## Try customer QR from another device

On a trusted local network, use the computer's LAN IP for the preview URL and customer QR links. Windows Firewall may need to allow the chosen port on the private network. The phone and POS open the same server.

```powershell
$env:VASUKI_HOST = '0.0.0.0'
$env:VASUKI_PUBLIC_ORIGIN = 'http://192.168.1.10:4173'
npm.cmd start
```

Replace the example IP with your PC's LAN IP and open that same address. NFC writing needs a browser that exposes Web NFC and an appropriate secure origin. The profile link and downloadable QR offer another sharing route.

## Remaining production integrations

Live Razorpay payments, existing app account and profile migration, premium plan billing, existing premium or video themes, invoice email, and printer or hardware integrations need separate connections. The profile route uses the existing `/c/{profileId}` shape with IDs generated for this workspace. Existing activation codes, profile IDs, and accounts require a verified migration before they can be used here. COD requests and restaurant payment records are local. Printed store documents are order receipts. For a public release, configure HTTPS and secure cookies, a managed data backup, and production account verification.
