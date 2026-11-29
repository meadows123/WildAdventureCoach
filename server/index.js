import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createBooking,
  registerLakeDistrict,
  retreatCapacity,
  waitlist,
  sendContact,
  registerInterest
} from '../api/lib/handlers.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Configure CORS to allow requests from frontend
// In development, allow common localhost ports
const allowedOrigins = process.env.CLIENT_URL 
  ? [
      process.env.CLIENT_URL,
      'https://www.wildadventurecoach.com',
      'https://wildadventurecoach.com',
      'https://wildadventurecoach.onrender.com'
    ]
  : ['http://localhost:3000', 'http://localhost:5173', 'http://127.0.0.1:3000', 'http://127.0.0.1:5173'];

app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    // In development, allow all origins
    if (process.env.NODE_ENV !== 'production') {
      return callback(null, true);
    }
    
    // In production, check against allowed origins
    if (allowedOrigins.some(allowed => origin === allowed || origin.startsWith(allowed))) {
      callback(null, true);
    } else {
      // Log the blocked origin for debugging
      console.log('🚫 CORS blocked origin:', origin);
      console.log('✅ Allowed origins:', allowedOrigins);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true
}));
app.use(express.json());

// API routes — the same handlers Azure Functions serves in production (api/).
// Mounted at both / and /api so either base URL works locally.
const api = express.Router();
const send = (res, { status, body }) => res.status(status).json(body);

api.post('/create-booking', async (req, res) => send(res, await createBooking(req.body)));
api.post('/register-lake-district', async (req, res) => send(res, await registerLakeDistrict(req.body)));
api.get('/retreat-capacity/:retreatName', async (req, res) => send(res, await retreatCapacity(req.params.retreatName)));
api.post('/waitlist', async (req, res) => send(res, await waitlist(req.body)));
api.post('/send-contact', async (req, res) => send(res, await sendContact(req.body)));
api.post('/register-interest', async (req, res) => send(res, await registerInterest(req.body)));

app.use('/api', api);
app.use(api);

// Serve static files from the React app build directory
const buildPath = path.join(__dirname, '..', 'build');

// Add error handling middleware for static files
app.use(express.static(buildPath, {
  maxAge: process.env.NODE_ENV === 'production' ? '1y' : 0, // Cache in production, no cache in dev
  etag: true,
  setHeaders: (res, filePath) => {
    // Add cache control headers
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
  }
}));

// Catch-all handler: send back React's index.html for any request that doesn't match an API route
// Note: Express 5.x requires regex pattern for catch-all routes
app.get(/.*/, (req, res, next) => {
  // Skip API routes
  if (req.path.startsWith('/api/') ||
      req.path.startsWith('/create-booking') ||
      req.path.startsWith('/register-lake-district') ||
      req.path.startsWith('/retreat-capacity') ||
      req.path.startsWith('/send-contact') ||
      req.path.startsWith('/register-interest') ||
      req.path.startsWith('/waitlist')) {
    return next();
  }
  
  // For all other routes, serve index.html (SPA routing)
  const indexPath = path.join(buildPath, 'index.html');
  res.sendFile(indexPath, (err) => {
    if (err) {
      console.error('❌ Error serving index.html:', err);
      res.status(500).send('Error loading page');
    }
  });
});

const PORT = process.env.PORT || 4242;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📍 Endpoint: http://0.0.0.0:${PORT}`);
  console.log(`📁 Serving static files from: ${buildPath}`);
  console.log(`🔑 Environment check:`);
  console.log(`   - CLIENT_URL: ${process.env.CLIENT_URL || '❌ Missing'}`);
  console.log(`   - SUPABASE_URL: ${process.env.SUPABASE_URL ? '✅ Set' : '❌ Missing'}`);
  console.log(`   - SUPABASE_SERVICE_KEY: ${process.env.SUPABASE_SERVICE_KEY ? '✅ Set' : '❌ Missing'}`);
});

