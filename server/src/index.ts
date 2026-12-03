import { app } from './app.js';
import { env, mailConfig } from './env.js';
import { startOutboxWorker } from './lib/mail/outbox.js';

// Safety net: route handlers are wrapped with asyncHandler, so this should never fire.
// If it does, log it loudly instead of letting one stray promise take the API down.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

app.listen(env.port, () => {
  console.log(`Server listening on http://localhost:${env.port}`);
});

// Sends queued email (invitations, password resets, guideline changes) in the background.
const { transport } = mailConfig();
startOutboxWorker();
console.log(`Email outbox worker started (MAIL_TRANSPORT=${transport})`);
