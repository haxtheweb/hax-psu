<?php
// Hands login off to this box's IAM host. Deliberately does NOT bootstrap
// IAM/HAXcms: no session_start, no refresh token, no OIDC, so the bare
// domain (and the CDN assets it serves) stays cookieless.
// Host comes from /var/IAMCONFIG.php so prod/stage/dev each hand off to
// their own iam.<base> host; falls back to prod if the file is absent.
if (file_exists('/var/IAMCONFIG.php')) {
  include_once '/var/IAMCONFIG.php';
}
$proto = defined('IAM_PROTOCOL') ? IAM_PROTOCOL : 'https://';
$iam   = defined('IAM_EMPOWERED') ? IAM_EMPOWERED : 'iam';
$base  = defined('IAM_BASE_DOMAIN') ? IAM_BASE_DOMAIN : 'hax.psu.edu';
header('Cache-Control: no-store');
header('Location: ' . $proto . $iam . '.' . $base . '/login.php', true, 302);
exit;
