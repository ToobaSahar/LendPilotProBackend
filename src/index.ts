import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = parseInt(process.env.PORT || '5000', 10);

// Middleware
app.use(helmet()); // Security headers
// CORS configuration - allow localhost and local network access
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps, Postman, health checks, etc.)
    if (!origin) return callback(null, true);
    
    // Allow deployed frontend
    const allowedOrigins = [
      'https://main.dn2lxirkfx1iu.amplifyapp.com',
      process.env.FRONTEND_URL
    ].filter(Boolean);
    
    // Allow localhost and local network IPs for development
    if (
      origin.includes('localhost') ||
      origin.includes('127.0.0.1') ||
      /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(origin)
    ) {
      return callback(null, true);
    }
    
    // Check if origin is in allowed list
    if (allowedOrigins.some(allowed => origin === allowed)) {
      return callback(null, true);
    }
    
    // For development, allow all origins
    if (process.env.NODE_ENV === 'development') {
      return callback(null, true);
    }
    
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true
}));
app.use(express.json()); // Parse JSON bodies
app.use(express.urlencoded({ extended: true })); // Parse URL-encoded bodies
app.use(morgan('dev')); // Logging

// Health check endpoints (for App Runner and general health checks)
app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    message: 'Lend Pilot Pro API is running'
  });
});

app.get('/', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    message: 'Lend Pilot Pro API is running'
  });
});

// Health check endpoint
app.get('/api/health', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'success',
    message: 'Lend Pilot Pro API is running',
    timestamp: new Date().toISOString()
  });
});

// API Routes
app.get('/api', (req: Request, res: Response) => {
  res.json({
    message: 'Welcome to Lend Pilot Pro API',
    version: '1.0.0',
    endpoints: {
      health: '/api/health',
      // Add more endpoints as needed
    }
  });
});

// Import routes
import developmentRoutes from './routes/development';
import bridgingRoutes from './routes/bridging';
import commercialRoutes from './routes/commercial';
import authRoutes from './routes/auth';
import loansRoutes from './routes/loans';
app.use('/api/development', developmentRoutes);
app.use('/api/bridging', bridgingRoutes);
app.use('/api/commercial', commercialRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/loans', loansRoutes);

// Error handling middleware
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    status: 'error',
    message: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

// 404 handler
app.use((req: Request, res: Response) => {
  res.status(404).json({
    status: 'error',
    message: 'Route not found'
  });
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server is running on port ${PORT}`);
  console.log(`📍 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🔗 API URL (localhost): http://192.168.0.localhost:${PORT}/api`);
  console.log(`🌐 API URL (network): http://0.0.0.0:${PORT}/api`);
  console.log(`📱 Accessible from mobile devices on same network`);
});

export default app;

