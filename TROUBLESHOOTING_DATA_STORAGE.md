# Troubleshooting Data Storage Issues

## If data is not being stored, check the following:

### 1. Check Backend Console Logs

After clicking "Search Finance", look for these logs in your **backend terminal**:

```
🚀 Starting data storage process...
✅ Supabase service client is configured
📧 Email extracted: "user@example.com"
📧 Storing form data with email: user@example.com
📦 Form data to store: {...}
📦 Attempting to insert into development_finance_applications table...
```

### 2. Most Common Issue: Migration Not Run

**If you see this error:**
```
❌ Error storing development finance application:
❌ Error code: 23502
❌ Error message: null value in column "user_id" violates not-null constraint
```

**Solution:** Run the migration script:
```sql
-- Run this in Supabase SQL Editor:
-- File: backend/sql/update_tables_for_email_linking.sql
```

This makes `user_id` nullable and adds `email` column to loan tables.

### 3. Check Environment Variables

Make sure these are set in `backend/.env`:
```env
SUPABASE_URL=your_supabase_url
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
```

**If you see:**
```
❌ Supabase service client not configured
```

**Solution:** Check your `.env` file and restart the backend server.

### 4. Check Email Field

**If you see:**
```
❌ No email provided - form data will not be stored
```

**Solution:** Make sure the email field is filled in the development finance form.

### 5. Check Table Structure

Verify your tables have:
- `user_id` column is **nullable** (NOT NULL removed)
- `email` column exists in all three tables
- All required columns exist

Run this in Supabase SQL Editor to check:
```sql
-- Check development_finance_applications
SELECT column_name, is_nullable, data_type 
FROM information_schema.columns 
WHERE table_name = 'development_finance_applications' 
AND column_name IN ('user_id', 'email');

-- Check development_loan_searches
SELECT column_name, is_nullable, data_type 
FROM information_schema.columns 
WHERE table_name = 'development_loan_searches' 
AND column_name IN ('user_id', 'email');

-- Check development_loan_results
SELECT column_name, is_nullable, data_type 
FROM information_schema.columns 
WHERE table_name = 'development_loan_results' 
AND column_name IN ('user_id', 'email');
```

### 6. Expected Log Flow

When everything works, you should see:

```
🚀 Starting data storage process...
✅ Supabase service client is configured
📧 Email extracted: "user@example.com"
📧 Storing form data with email: user@example.com
📦 Form data to store: {...}
📦 Attempting to insert into development_finance_applications table...
✅ Successfully stored development finance application
✅ Stored record ID: abc123
📦 Starting to store API response (loan results)...
🔍 storeDevelopmentLoanResults called with: {...}
📊 Processing 63 loan results for storage
📦 Inserting search metadata into development_loan_searches...
✅ Successfully stored loan search with ID: xyz789
📦 Inserting 63 loan results into development_loan_results...
✅ Successfully stored 63 loan results
✅ Stored API response: 63 loan results for search xyz789
✅ Data storage process completed
```

### 7. If Still Not Working

1. **Check backend terminal** for error messages
2. **Check Supabase Dashboard → Logs** for database errors
3. **Verify migration script was run** (see step 2)
4. **Restart backend server** after changing `.env` file





















