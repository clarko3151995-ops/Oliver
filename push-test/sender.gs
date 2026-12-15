/**
 * Oscar push test sender (a standalone Apps Script, separate from the live Oscar script).
 *
 * Setup (Project Settings > Script Properties):
 *   FCM_SERVICE_ACCOUNT  the whole JSON file from Firebase > Project settings > Service accounts > Generate new private key
 *   TEST_TOKEN           the code copied from the push test page on the phone
 * Then run sendTestPush and allow it when asked. The log shows Firebase's answer.
 * The private key lives only in Script Properties: never paste it into code, a note or a chat.
 */

function sendTestPush() {
  const props = PropertiesService.getScriptProperties();
  const sa = JSON.parse(props.getProperty('FCM_SERVICE_ACCOUNT') || 'null');
  const token = (props.getProperty('TEST_TOKEN') || '').trim();
  if (!sa || !sa.private_key || !sa.client_email || !sa.project_id) throw new Error('FCM_SERVICE_ACCOUNT is missing or not the service-account JSON file.');
  if (!token) throw new Error('TEST_TOKEN is missing: copy the code from the push test page.');

  const res = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + sa.project_id + '/messages:send', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + fcmAccessToken_(sa) },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      message: {
        token: token,
        notification: { title: 'Oscar', body: 'Test alert: your accountant asked about a $45.10 receipt.' },
        webpush: { fcm_options: { link: 'https://clarko3151995-ops.github.io/Oliver/push-test/' } }
      }
    })
  });
  const code = res.getResponseCode();
  Logger.log(code === 200 ? 'Sent. Look at the phone.' : 'Failed (' + code + '): ' + res.getContentText());
  return code;
}

// Signs a short-lived JWT with the service account's RSA key and trades it for an access token.
function fcmAccessToken_(sa) {
  const b64 = s => Utilities.base64EncodeWebSafe(s).replace(/=+$/, '');
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600
  }));
  const sig = Utilities.base64EncodeWebSafe(
    Utilities.computeRsaSha256Signature(head + '.' + claim, sa.private_key)).replace(/=+$/, '');
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    muteHttpExceptions: true,
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + sig }
  });
  const body = JSON.parse(res.getContentText());
  if (!body.access_token) throw new Error('Google refused the service account: ' + res.getContentText());
  return body.access_token;
}
