// Azure Functions (v4 model) served by Azure Static Web Apps under /api/*.
import { app } from '@azure/functions';
import {
  createBooking,
  registerLakeDistrict,
  retreatCapacity,
  waitlist,
  sendContact,
  registerInterest
} from '../../lib/handlers.js';

const toResponse = ({ status, body }) => ({ status, jsonBody: body });

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

const post = (name, handler) =>
  app.http(name, {
    methods: ['POST'],
    authLevel: 'anonymous',
    route: name,
    handler: async (request) => toResponse(await handler(await readJson(request)))
  });

post('create-booking', createBooking);
post('register-lake-district', registerLakeDistrict);
post('waitlist', waitlist);
post('send-contact', sendContact);
post('register-interest', registerInterest);

app.http('retreat-capacity', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'retreat-capacity/{retreatName}',
  handler: async (request) => toResponse(await retreatCapacity(request.params.retreatName))
});
