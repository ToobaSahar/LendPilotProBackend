# Lend Pilot Pro - Backend

Express.js backend API for the Lend Pilot Pro application.

## Getting Started

1. Install dependencies:
```bash
npm install
```

2. Create a `.env` file based on `.env.example`:
```bash
cp .env.example .env
```

3. Configure your environment variables in `.env`:
   - Set your Supabase credentials
   - Update PORT if needed
   - Set JWT_SECRET for authentication

4. Run the development server:
```bash
npm run dev
```

The API will be available at [http://localhost:5000](http://localhost:5000)

## Production

```bash
npm start
```

## API Endpoints

### Health Check
- `GET /api/health` - Check if the API is running

### Base
- `GET /api` - API information and available endpoints

## Technologies Used

- Express.js
- Supabase JS Client
- Helmet (Security)
- CORS
- Morgan (Logging)
- Dotenv (Environment variables)

## Project Structure

```
backend/
├── config/
│   └── supabase.js      # Supabase client configuration
├── routes/              # API route definitions
├── controllers/         # Business logic
├── middleware/          # Custom middleware
├── index.js             # Main application file
├── package.json
└── .env.example         # Environment variables template
```

## Connecting to Supabase

1. Create a project on [Supabase](https://supabase.com)
2. Get your project URL and API keys from Settings > API
3. Update the `.env` file with your credentials
4. The Supabase client is configured in `config/supabase.js`

## Adding New Routes

1. Create a route file in `routes/` (e.g., `loans.js`)
2. Create corresponding controller in `controllers/`
3. Import and use in `index.js`:
```javascript
const loanRoutes = require('./routes/loans');
app.use('/api/loans', loanRoutes);
```

