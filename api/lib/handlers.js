// Framework-agnostic route handlers shared by the Azure Functions API (api/src/functions)
// and the local Express dev server (server/index.js).
// Each handler takes the parsed request body or params and returns { status, body }.
import { addBooking, getAvailableSpots, generateBookingReference, saveLead, getRetreatStats } from './supabase.js';
import { sendBookingConfirmationEmail, sendAdminNotification, sendContactEmail } from './sendEmail.js';

const ok = (body) => ({ status: 200, body });
const fail = (status, error) => ({ status, body: { error } });

// Retreat prices (in pence, GBP)
const retreatPrices = {
  'Hiking and Yoga Retreat - August': 149900,
  'Hiking and Yoga Retreat - July': 125000,
  'Hiking and Yoga Retreat - July - Standard Accommodation': 125000,
  'Hiking and Yoga Retreat - July - Premium Quarters': 143000,
  'Hiking & Yoga Retreat Chamonix': 125000,
  'Hiking & Yoga Retreat Chamonix - Basic Single': 125000,
  'Hiking & Yoga Retreat Chamonix - Economy Single': 145000,
  'Hiking & Yoga Retreat Chamonix - Double': 170000
};

// Retreat deposits (in pence, GBP)
const retreatDeposits = {
  'Hiking and Yoga Retreat - August': 25000,
  'Hiking and Yoga Retreat - July': 37500,
  'Hiking and Yoga Retreat - July - Standard Accommodation': 37500,
  'Hiking and Yoga Retreat - July - Premium Quarters': 37500,
  'Hiking & Yoga Retreat Chamonix': 25000,
  'Hiking & Yoga Retreat Chamonix - Basic Single': 25000,
  'Hiking & Yoga Retreat Chamonix - Economy Single': 25000,
  'Hiking & Yoga Retreat Chamonix - Double': 25000
};

// Map display names to database pricing keys
const retreatPricingMapping = {
  'Hiking & Yoga Retreat - Tour du Mont Blanc': 'Hiking and Yoga Retreat - August',
  'Hiking and Yoga Retreat - August': 'Hiking and Yoga Retreat - August',
  'Hiking and Yoga Retreat in Chamonix': 'Hiking & Yoga Retreat Chamonix',
  'Hiking & Yoga Retreat Chamonix': 'Hiking & Yoga Retreat Chamonix'
};

const LAKE_DISTRICT_RETREAT_NAME = 'Lake District Retreat';
const LAKE_DISTRICT_DEPOSIT = 5000; // £50.00 in pence

const filled = (v) => v !== undefined && v !== null && String(v).trim() !== '';

async function hasSpace(retreatName) {
  try {
    const availableSpots = await getAvailableSpots(retreatName);
    console.log('📊 Available spots for', retreatName, ':', availableSpots);
    return availableSpots >= 1;
  } catch (capacityError) {
    // Better to allow the booking than block it if the check itself fails
    console.error('❌ Capacity check error:', capacityError);
    return true;
  }
}

async function sendEmails(guestBooking, ownerBooking = guestBooking) {
  try {
    const r = await sendBookingConfirmationEmail(guestBooking);
    if (!r.success) console.error('❌ Failed to send confirmation email:', r.error);
  } catch (e) {
    console.error('❌ Error sending confirmation email:', e);
  }
  try {
    const r = await sendAdminNotification(ownerBooking);
    if (!r.success) console.error('❌ Failed to send retreat-owner notification:', r.error);
  } catch (e) {
    console.error('❌ Error sending retreat-owner notification:', e);
  }
}

// Create a booking that will be paid by bank transfer
export async function createBooking(body = {}) {
  console.log('📝 Creating booking for:', body.email);
  const { retreat, accommodationType, email, firstName, lastName, gender, age, beenHiking, hikingExperience } = body;

  if (![retreat, email, firstName, lastName, gender, age, beenHiking, hikingExperience].every(filled)) {
    return fail(400, 'Missing required fields');
  }

  if (retreat === 'Hiking & Yoga Retreat Chamonix' && !filled(accommodationType)) {
    return fail(400, 'Please select an accommodation option');
  }

  const pricingRetreatName = retreatPricingMapping[retreat] || retreat;
  const pricingRetreatKey = filled(accommodationType)
    ? `${pricingRetreatName} - ${accommodationType}`
    : pricingRetreatName;

  const depositAmount = retreatDeposits[pricingRetreatKey] || retreatDeposits[pricingRetreatName];
  const fullPriceAmount = retreatPrices[pricingRetreatKey] || retreatPrices[pricingRetreatName];

  if (!depositAmount || !fullPriceAmount) {
    console.log('❌ Invalid pricing:', { retreat, pricingRetreatKey });
    return fail(400, 'Invalid retreat selection');
  }

  if (!(await hasSpace(retreat))) {
    return fail(400, 'Sorry, this retreat is sold out!');
  }

  // Reference the guest quotes on their bank transfer, so it can be matched to this booking
  const bookingReference = await generateBookingReference(firstName, lastName);

  try {
    const savedBooking = await addBooking({
      stripe_session_id: bookingReference,
      retreat_name: pricingRetreatName,
      first_name: firstName,
      last_name: lastName,
      email,
      gender,
      age: parseInt(age),
      been_hiking: beenHiking,
      hiking_experience: hikingExperience,
      accommodation_type: accommodationType || null,
      participants: 1,
      amount_paid: depositAmount,
      payment_status: 'pending_transfer'
    });
    console.log('✅ Booking saved to Supabase:', bookingReference);

    await sendEmails(savedBooking);
    return ok({ success: true, booking: savedBooking });
  } catch (error) {
    console.error('❌ Error creating booking:', error);
    return fail(500, error.message || 'Failed to create booking');
  }
}

// Register for the Lake District retreat (holds a spot; deposit is collected later by bank transfer)
export async function registerLakeDistrict(body = {}) {
  console.log('📝 Creating Lake District registration for:', body.email);
  const { firstName, lastName, email, phone, gender, age, room, dietary, hikingExperience, medical } = body;

  if (![firstName, lastName, email, phone, gender, age, room].every(filled)) {
    return fail(400, 'Missing required fields');
  }

  if (!(await hasSpace(LAKE_DISTRICT_RETREAT_NAME))) {
    return fail(400, 'Sorry, this retreat is sold out!');
  }

  const bookingReference = await generateBookingReference(firstName, lastName);

  try {
    const savedBooking = await addBooking({
      stripe_session_id: bookingReference,
      retreat_name: LAKE_DISTRICT_RETREAT_NAME,
      first_name: firstName,
      last_name: lastName,
      email,
      gender,
      age: parseInt(age),
      been_hiking: null,
      hiking_experience: hikingExperience || null,
      accommodation_type: room,
      participants: 1,
      amount_paid: LAKE_DISTRICT_DEPOSIT,
      payment_status: 'pending_transfer'
    });
    console.log('✅ Lake District registration saved to Supabase:', bookingReference);

    // Fold the fields this form collects (that the booking record has no columns for)
    // into hiking_experience so they still reach the owner via the admin template.
    const extraDetails = [
      `Phone: ${phone}`,
      `Dietary: ${dietary || 'None provided'}`,
      `Medical: ${medical || 'None provided'}`
    ].join(' | ');

    await sendEmails(savedBooking, {
      ...savedBooking,
      hiking_experience: [savedBooking.hiking_experience, extraDetails].filter(Boolean).join(' — ')
    });
    return ok({ success: true, booking: savedBooking });
  } catch (error) {
    console.error('❌ Error creating Lake District registration:', error);
    return fail(500, error.message || 'Failed to register');
  }
}

// Retreat capacity and available spots
export async function retreatCapacity(retreatName) {
  try {
    return ok(await getRetreatStats(retreatName));
  } catch (error) {
    console.error('❌ Error fetching capacity:', error);
    return fail(500, error.message);
  }
}

// Waitlist (logged only — no table yet)
export async function waitlist(body = {}) {
  const { email, retreat } = body;
  if (!email || !retreat) return fail(400, 'Missing required fields');
  console.log('✅ Waitlist signup:', { email, retreat, timestamp: new Date().toISOString() });
  return ok({ success: true, message: 'Successfully joined waitlist' });
}

// Contact form
export async function sendContact(body = {}) {
  const { name, email, message } = body;
  if (!name || !email || !message) return fail(400, 'Missing required fields');

  try {
    console.log('📧 New contact form submission from:', email);
    const emailResult = await sendContactEmail({ name, email, message });
    if (!emailResult.success) {
      // Still return success to the user, but log the error
      console.error('❌ Failed to send contact email:', emailResult.error);
    }
    return ok({ success: true, message: 'Thank you for contacting us! We\'ll get back to you soon.' });
  } catch (error) {
    console.error('❌ Contact form error:', error);
    return fail(500, 'Failed to process contact form');
  }
}

// Register interest — saves lead to Supabase and notifies owner by email
export async function registerInterest(body = {}) {
  const { email, interest = '2027 Spring & Summer', source = 'retreats-page' } = body;

  if (!filled(email)) return fail(400, 'Email is required');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return fail(400, 'Invalid email address');

  try {
    await saveLead({ email: email.trim().toLowerCase(), interest, source });
    console.log('✅ Lead saved:', { email: email.trim(), interest, source });

    try {
      await sendContactEmail({
        name: 'New 2027 Interest Lead',
        email: email.trim(),
        message: `A visitor registered interest in: ${interest}\n\nSource: ${source}\nTimestamp: ${new Date().toLocaleString()}`,
      });
    } catch (emailErr) {
      // Non-fatal — lead is already stored in the database
      console.error('⚠️  Lead saved but owner notification failed:', emailErr);
    }
    return ok({ success: true });
  } catch (error) {
    console.error('❌ Error registering interest:', error);
    return fail(500, 'Failed to register interest. Please try again.');
  }
}
