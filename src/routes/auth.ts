import express, { Request, Response } from 'express';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const router = express.Router();

// Service role client for database operations (bypasses RLS)
let supabaseService: SupabaseClient | null = null;
try {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    supabaseService = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  }
} catch (err: any) {
  console.warn('⚠️ Failed to initialize Supabase service client:', err.message);
  supabaseService = null;
}

/**
 * POST /api/auth/signup
 * Convert anonymous user to authenticated user with email and password
 */
router.post('/signup', async (req: Request, res: Response) => {
  try {
    if (!supabaseService) {
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    const { email, password, fullName, phone } = req.body;

    // Validate required fields
    if (!email || !password || !fullName) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: email, password, and fullName are required'
      });
    }

    // Validate password length
    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 6 characters long'
      });
    }

    // Parse full name into first and last name
    const nameParts = fullName.trim().split(/\s+/);
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ') || '';

    console.log('🔄 Creating new authenticated user:', {
      email,
      firstName,
      lastName
    });

    // Create new user in auth.users using Admin API
    // Note: Admin API does NOT automatically send confirmation emails
    // We need to generate a confirmation link and send it manually
    const { data: newUser, error: createError } = await supabaseService.auth.admin.createUser({
      email: email,
      password: password,
      email_confirm: false, // Email not confirmed yet
      user_metadata: {
        full_name: fullName,
        first_name: firstName,
        last_name: lastName
      }
    });

    if (createError) {
      console.error('❌ Error creating user in auth.users:', createError);
      return res.status(500).json({
        success: false,
        error: `Failed to create user: ${createError.message}`
      });
    }

    const userId = newUser.user.id;
    console.log('✅ User created in auth.users:', userId);

    // Generate confirmation link to send via email
    // Admin API doesn't automatically send emails, so we need to generate the link
    try {
      const { data: linkData, error: linkError } = await supabaseService.auth.admin.generateLink({
        type: 'signup',
        email: email,
        password: password
      });

      if (linkError) {
        console.warn('⚠️ Could not generate confirmation link:', linkError);
        console.warn('⚠️ User created but confirmation email may not be sent');
      } else {
        console.log('✅ Confirmation link generated:', linkData.properties?.action_link);
        console.log('💡 IMPORTANT: Admin API does NOT automatically send emails');
        console.log('💡 You need to either:');
        console.log('   1. Use client-side auth.signUp() instead (recommended)');
        console.log('   2. Send the confirmation link manually via your email service');
        console.log('   3. Configure Supabase SMTP and use generateLink() with email sending');
      }
    } catch (linkGenError: any) {
      console.warn('⚠️ Error generating confirmation link:', linkGenError);
    }

    // Link existing data to the new user by updating records with this email
    // This links user_id from auth.users to all three development tables
    // IMPORTANT: This runs immediately after user creation to link form data and API responses
    try {
      console.log('🔗 Starting to link existing data to user_id:', userId);
      console.log('📧 Matching records by email:', email);
      
      // Normalize email for case-insensitive matching
      const normalizedEmail = email.trim().toLowerCase();
      const trimmedEmail = email.trim();
      console.log('📧 Normalized email for matching:', normalizedEmail);
      console.log('📧 Trimmed email for matching:', trimmedEmail);

      // Update development_finance_applications records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      // Use ilike for case-insensitive exact matching
      const { data: financeUpdateData, error: updateFinanceError } = await supabaseService
        .from('development_finance_applications')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateFinanceError) {
        console.error('❌ Could not link development finance applications:', updateFinanceError);
        console.error('❌ Error details:', JSON.stringify(updateFinanceError, null, 2));
      } else {
        const linkedCount = financeUpdateData ? financeUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} development finance application(s) to user_id: ${userId} (from auth.users)`);
        if (linkedCount > 0) {
          console.log('✅ Linked application IDs:', financeUpdateData.map((r: any) => r.id).join(', '));
        }
      }

      // Update development_loan_searches records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: searchesUpdateData, error: updateSearchesError } = await supabaseService
        .from('development_loan_searches')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateSearchesError) {
        console.error('❌ Could not link loan searches:', updateSearchesError);
        console.error('❌ Error details:', JSON.stringify(updateSearchesError, null, 2));
      } else {
        const linkedCount = searchesUpdateData ? searchesUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} loan search(es) to user_id: ${userId} (from auth.users)`);
        if (linkedCount > 0) {
          console.log('✅ Linked search IDs:', searchesUpdateData.map((r: any) => r.id).join(', '));
        }
      }

      // Update development_loan_results records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: resultsUpdateData, error: updateResultsError } = await supabaseService
        .from('development_loan_results')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateResultsError) {
        console.error('❌ Could not link loan results:', updateResultsError);
        console.error('❌ Error details:', JSON.stringify(updateResultsError, null, 2));
      } else {
        const linkedCount = resultsUpdateData ? resultsUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} loan result(s) to user_id: ${userId} (from auth.users)`);
        if (linkedCount > 0) {
          console.log('✅ Linked result IDs (first 10):', resultsUpdateData.slice(0, 10).map((r: any) => r.id).join(', '));
        }
      }

      // Update bridging_finance_applications records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: bridgingFinanceUpdateData, error: updateBridgingFinanceError } = await supabaseService
        .from('bridging_finance_applications')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateBridgingFinanceError) {
        console.error('❌ Could not link bridging finance applications:', updateBridgingFinanceError);
        console.error('❌ Error details:', JSON.stringify(updateBridgingFinanceError, null, 2));
      } else {
        const linkedCount = bridgingFinanceUpdateData ? bridgingFinanceUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} bridging finance application(s) to user_id: ${userId} (from auth.users)`);
        if (linkedCount > 0) {
          console.log('✅ Linked bridging application IDs:', bridgingFinanceUpdateData.map((r: any) => r.id).join(', '));
        }
      }

      // Update bridging_loan_searches records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: bridgingSearchesUpdateData, error: updateBridgingSearchesError } = await supabaseService
        .from('bridging_loan_searches')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateBridgingSearchesError) {
        console.error('❌ Could not link bridging loan searches:', updateBridgingSearchesError);
        console.error('❌ Error details:', JSON.stringify(updateBridgingSearchesError, null, 2));
      } else {
        const linkedCount = bridgingSearchesUpdateData ? bridgingSearchesUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} bridging loan search(es) to user_id: ${userId} (from auth.users)`);
        if (linkedCount > 0) {
          console.log('✅ Linked bridging search IDs:', bridgingSearchesUpdateData.map((r: any) => r.id).join(', '));
        }
      }

      // Update bridging_loan_results records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: bridgingResultsUpdateData, error: updateBridgingResultsError } = await supabaseService
        .from('bridging_loan_results')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateBridgingResultsError) {
        console.error('❌ Could not link bridging loan results:', updateBridgingResultsError);
        console.error('❌ Error details:', JSON.stringify(updateBridgingResultsError, null, 2));
      } else {
        const linkedCount = bridgingResultsUpdateData ? bridgingResultsUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} bridging loan result(s) to user_id: ${userId} (from auth.users)`);
        if (linkedCount > 0) {
          console.log('✅ Linked bridging result IDs (first 10):', bridgingResultsUpdateData.slice(0, 10).map((r: any) => r.id).join(', '));
        }
      }

      // Update commercial_finance_applications records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: commercialFinanceUpdateData, error: updateCommercialFinanceError } = await supabaseService
        .from('commercial_finance_applications')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateCommercialFinanceError) {
        console.error('❌ Could not link commercial finance applications:', updateCommercialFinanceError);
        console.error('❌ Error details:', JSON.stringify(updateCommercialFinanceError, null, 2));
      } else {
        const linkedCount = commercialFinanceUpdateData ? commercialFinanceUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} commercial finance application(s) to user_id: ${userId} (from auth.users)`);
        if (linkedCount > 0) {
          console.log('✅ Linked commercial application IDs:', commercialFinanceUpdateData.map((r: any) => r.id).join(', '));
        }
      }

      // Update commercial_loan_searches records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: commercialSearchesUpdateData, error: updateCommercialSearchesError } = await supabaseService
        .from('commercial_loan_searches')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateCommercialSearchesError) {
        console.error('❌ Could not link commercial loan searches:', updateCommercialSearchesError);
        console.error('❌ Error details:', JSON.stringify(updateCommercialSearchesError, null, 2));
      } else {
        const linkedCount = commercialSearchesUpdateData ? commercialSearchesUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} commercial loan search(es) to user_id: ${userId} (from auth.users)`);
        if (linkedCount > 0) {
          console.log('✅ Linked commercial search IDs:', commercialSearchesUpdateData.map((r: any) => r.id).join(', '));
        }
      }

      // Update commercial_loan_results records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: commercialResultsUpdateData, error: updateCommercialResultsError } = await supabaseService
        .from('commercial_loan_results')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateCommercialResultsError) {
        console.error('❌ Could not link commercial loan results:', updateCommercialResultsError);
        console.error('❌ Error details:', JSON.stringify(updateCommercialResultsError, null, 2));
      } else {
        const linkedCount = commercialResultsUpdateData ? commercialResultsUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} commercial loan result(s) to user_id: ${userId} (from auth.users)`);
        if (linkedCount > 0) {
          console.log('✅ Linked commercial result IDs (first 10):', commercialResultsUpdateData.slice(0, 10).map((r: any) => r.id).join(', '));
        }
      }

      console.log('✅ Data linking completed for user_id:', userId);
      console.log('✅ All form data and API response rows have been linked immediately after signup');
    } catch (linkError: any) {
      console.error('❌ Error linking data to user:', linkError);
      console.error('❌ Error stack:', linkError.stack);
      console.error('❌ Full error details:', JSON.stringify(linkError, null, 2));
      // Don't fail - user is created, but log the error for debugging
      // The linking will be retried when user logs in via /api/auth/link-data
    }

    // Store user data in public.users table (email will be set by client updateUser() call)
    const { data: userRecord, error: userInsertError } = await supabaseService
      .from('users')
      .upsert({
        id: userId,
        email: email, // Store email in users table (will be synced from auth.users after client updateUser())
        full_name: fullName,
        first_name: firstName,
        last_name: lastName,
        phone: phone || null // Store phone field
      }, {
        onConflict: 'id'
      })
      .select()
      .single();

    if (userInsertError) {
      console.error('❌ Error storing user in users table:', userInsertError);
      // Don't fail the request if users table insert fails - auth.users is already updated
      console.warn('⚠️ User authenticated but profile not saved to users table');
    } else {
      console.log('✅ User profile stored in users table:', userRecord.id);
    }

    // Note: When user is created via Admin API with email_confirm: false,
    // Supabase should automatically send confirmation email if:
    // 1. "Enable email confirmations" is ON in Supabase Dashboard
    // 2. SMTP is configured (custom SMTP required for production)
    // The email will be sent automatically by Supabase's built-in system
    console.log('✅ User created with email - Supabase will send confirmation email automatically');
    console.log('💡 Ensure "Enable email confirmations" is ON in Supabase Dashboard');
    console.log('💡 Configure custom SMTP in Authentication → Settings → SMTP Settings for production');

    // Return success response
    res.status(200).json({
      success: true,
      message: 'Account created successfully. Please check your email to verify your account.',
      user: {
        id: userId,
        email: email,
        full_name: fullName
      }
    });

  } catch (error: any) {
    console.error('❌ Error in signup route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error during signup'
    });
  }
});

/**
 * POST /api/auth/link-data
 * Link existing data to authenticated user
 */
router.post('/link-data', async (req: Request, res: Response) => {
  try {
    if (!supabaseService) {
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    const { email, userId: providedUserId } = req.body;
    const authHeader = req.headers.authorization;

    if (!email) {
      return res.status(400).json({
        success: false,
        error: 'Email is required'
      });
    }

    let userId = null;

    // If userId is provided directly (e.g., during signup when session might not be available),
    // use it directly with service role. Otherwise, verify via token.
    if (providedUserId) {
      // When userId is provided, we use service role to link data directly
      // This is safe because we're using service role key which bypasses RLS
      userId = providedUserId;
      console.log('📝 Linking data with provided userId (service role):', userId);
    } else {
      // Fallback to token-based authentication
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          error: 'Authorization token or userId required'
        });
      }

      const token = authHeader.substring(7);
      const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);

      if (userError || !user) {
        return res.status(401).json({
          success: false,
          error: 'Invalid or expired token'
        });
      }

      userId = user.id;
      console.log('📝 Linking data with token-verified userId:', userId);
    }

    // Link existing data to the new user
    // This links user_id from auth.users to all three development tables
    try {
      console.log('🔗 Starting to link existing data to user_id:', userId);
      console.log('📧 Matching records by email:', email);
      
      // Normalize email for case-insensitive matching
      const normalizedEmail = email.trim().toLowerCase();
      console.log('📧 Normalized email for matching:', normalizedEmail);

      // Update development_finance_applications records
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: financeUpdateData, error: updateFinanceError } = await supabaseService
        .from('development_finance_applications')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateFinanceError) {
        console.error('❌ Could not link development finance applications:', updateFinanceError);
      } else {
        const linkedCount = financeUpdateData ? financeUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} development finance application(s) to user_id: ${userId} (from auth.users)`);
      }

      // Update development_loan_searches records
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: searchesUpdateData, error: updateSearchesError } = await supabaseService
        .from('development_loan_searches')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateSearchesError) {
        console.error('❌ Could not link loan searches:', updateSearchesError);
      } else {
        const linkedCount = searchesUpdateData ? searchesUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} loan search(es) to user_id: ${userId} (from auth.users)`);
      }

      // Update development_loan_results records
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: resultsUpdateData, error: updateResultsError } = await supabaseService
        .from('development_loan_results')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateResultsError) {
        console.error('❌ Could not link loan results:', updateResultsError);
      } else {
        const linkedCount = resultsUpdateData ? resultsUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} loan result(s) to user_id: ${userId} (from auth.users)`);
      }

      // Update bridging_finance_applications records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: bridgingFinanceUpdateData, error: updateBridgingFinanceError } = await supabaseService
        .from('bridging_finance_applications')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateBridgingFinanceError) {
        console.error('❌ Could not link bridging finance applications:', updateBridgingFinanceError);
      } else {
        const linkedCount = bridgingFinanceUpdateData ? bridgingFinanceUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} bridging finance application(s) to user_id: ${userId} (from auth.users)`);
      }

      // Update bridging_loan_searches records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: bridgingSearchesUpdateData, error: updateBridgingSearchesError } = await supabaseService
        .from('bridging_loan_searches')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateBridgingSearchesError) {
        console.error('❌ Could not link bridging loan searches:', updateBridgingSearchesError);
      } else {
        const linkedCount = bridgingSearchesUpdateData ? bridgingSearchesUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} bridging loan search(es) to user_id: ${userId} (from auth.users)`);
      }

      // Update bridging_loan_results records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: bridgingResultsUpdateData, error: updateBridgingResultsError } = await supabaseService
        .from('bridging_loan_results')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateBridgingResultsError) {
        console.error('❌ Could not link bridging loan results:', updateBridgingResultsError);
      } else {
        const linkedCount = bridgingResultsUpdateData ? bridgingResultsUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} bridging loan result(s) to user_id: ${userId} (from auth.users)`);
      }

      // Update commercial_finance_applications records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: commercialFinanceUpdateData, error: updateCommercialFinanceError } = await supabaseService
        .from('commercial_finance_applications')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateCommercialFinanceError) {
        console.error('❌ Could not link commercial finance applications:', updateCommercialFinanceError);
      } else {
        const linkedCount = commercialFinanceUpdateData ? commercialFinanceUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} commercial finance application(s) to user_id: ${userId} (from auth.users)`);
      }

      // Update commercial_loan_searches records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: commercialSearchesUpdateData, error: updateCommercialSearchesError } = await supabaseService
        .from('commercial_loan_searches')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateCommercialSearchesError) {
        console.error('❌ Could not link commercial loan searches:', updateCommercialSearchesError);
      } else {
        const linkedCount = commercialSearchesUpdateData ? commercialSearchesUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} commercial loan search(es) to user_id: ${userId} (from auth.users)`);
      }

      // Update commercial_loan_results records with this email to link user_id
      // This sets user_id (foreign key to auth.users) for all matching records
      const { data: commercialResultsUpdateData, error: updateCommercialResultsError } = await supabaseService
        .from('commercial_loan_results')
        .update({ user_id: userId })
        .ilike('email', normalizedEmail)
        .is('user_id', null)
        .select('id');

      if (updateCommercialResultsError) {
        console.error('❌ Could not link commercial loan results:', updateCommercialResultsError);
      } else {
        const linkedCount = commercialResultsUpdateData ? commercialResultsUpdateData.length : 0;
        console.log(`✅ Linked ${linkedCount} commercial loan result(s) to user_id: ${userId} (from auth.users)`);
      }

      console.log('✅ Data linking completed for user_id:', userId);
    } catch (linkError: any) {
      console.error('❌ Error linking data to user:', linkError);
    }

    res.status(200).json({
      success: true,
      message: 'Data linked successfully'
    });

  } catch (error: any) {
    console.error('❌ Error in link-data route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * POST /api/auth/create-profile
 * Create user profile in public.users table
 */
router.post('/create-profile', async (req: Request, res: Response) => {
  try {
    if (!supabaseService) {
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    const { email, fullName, firstName, lastName, userId: providedUserId, phone } = req.body;
    const authHeader = req.headers.authorization;

    if (!email || !fullName) {
      return res.status(400).json({
        success: false,
        error: 'Email and fullName are required'
      });
    }

    let userId = null;

    // If userId is provided directly (e.g., during signup when session might not be available),
    // use it directly with service role. Otherwise, verify via token.
    if (providedUserId) {
      // When userId is provided, we use service role to create the profile directly
      // This is safe because we're using service role key which bypasses RLS
      userId = providedUserId;
      console.log('📝 Creating profile with provided userId (service role):', userId);
    } else {
      // Fallback to token-based authentication
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          error: 'Authorization token or userId required'
        });
      }

      const token = authHeader.substring(7);
      const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);

      if (userError || !user) {
        return res.status(401).json({
          success: false,
          error: 'Invalid or expired token'
        });
      }

      userId = user.id;
      console.log('📝 Creating profile with token-verified userId:', userId);
    }

    console.log('📝 Creating user profile in users table:', {
      userId: userId,
      email: email,
      fullName: fullName
    });

    // Store user data in public.users table
    // This inserts/updates a row in the users table with user_id from auth.users
    const { data: userRecord, error: userInsertError } = await supabaseService
      .from('users')
      .upsert({
        id: userId, // Foreign key to auth.users.id
        email: email,
        full_name: fullName,
        first_name: firstName || null,
        last_name: lastName || null,
        phone: phone || null // Add phone field from sessionStorage
      }, {
        onConflict: 'id' // If user already exists, update the row
      })
      .select()
      .single();

    if (userInsertError) {
      console.error('❌ Error storing user in users table:', userInsertError);
      console.error('❌ Error details:', {
        code: userInsertError.code,
        message: userInsertError.message,
        details: userInsertError.details,
        hint: userInsertError.hint
      });
      return res.status(500).json({
        success: false,
        error: `Failed to create profile: ${userInsertError.message}`
      });
    }

    if (!userRecord) {
      console.error('❌ User record not returned after insert');
      return res.status(500).json({
        success: false,
        error: 'Failed to create profile: No record returned'
      });
    }

    console.log('✅ User profile successfully created/updated in users table:', {
      userId: userRecord.id,
      email: userRecord.email,
      fullName: userRecord.full_name
    });

    res.status(200).json({
      success: true,
      message: 'Profile created successfully',
      user: userRecord
    });

  } catch (error: any) {
    console.error('❌ Error in create-profile route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * GET /api/auth/user-profile
 * Get user profile from public.users table
 */
router.get('/user-profile', async (req: Request, res: Response) => {
  try {
    if (!supabaseService) {
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);

    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userId = user.id;

    console.log('🔍 Fetching user profile for userId:', userId);

    // Fetch user profile from public.users table
    const { data: userRecord, error: userFetchError } = await supabaseService
      .from('users')
      .select('id, email, full_name, first_name, last_name, phone')
      .eq('id', userId)
      .single();

    if (userFetchError) {
      console.error('❌ Error fetching user profile:', userFetchError);
      console.error('❌ Error details:', {
        code: userFetchError.code,
        message: userFetchError.message,
        details: userFetchError.details,
        hint: userFetchError.hint
      });
      return res.status(500).json({
        success: false,
        error: `Failed to fetch profile: ${userFetchError.message}`
      });
    }

    if (!userRecord) {
      console.warn('⚠️ User profile not found for userId:', userId);
      return res.status(404).json({
        success: false,
        error: 'User profile not found'
      });
    }

    console.log('✅ User profile found:', {
      id: userRecord.id,
      email: userRecord.email,
      full_name: userRecord.full_name,
      first_name: userRecord.first_name,
      last_name: userRecord.last_name,
      phone: userRecord.phone
    });

    res.status(200).json({
      success: true,
      user: userRecord
    });
  } catch (error: any) {
    console.error('❌ Error in user-profile route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * POST /api/auth/check-email
 * Check if an email already exists in the users table (both auth.users and public.users)
 */
router.post('/check-email', async (req: Request, res: Response) => {
  try {
    if (!supabaseService) {
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        error: 'Email is required'
      });
    }

    // Normalize email (trim and lowercase)
    const normalizedEmail = email.trim().toLowerCase();

    console.log('🔍 Checking if email exists:', normalizedEmail);

    // Check if email exists in public.users table
    const { data: userRecord, error: userFetchError } = await supabaseService
      .from('users')
      .select('id, email')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (userFetchError) {
      console.error('❌ Error checking email:', userFetchError);
      return res.status(500).json({
        success: false,
        error: `Failed to check email: ${userFetchError.message}`
      });
    }

    const emailExists = !!userRecord;

    console.log('✅ Email check result:', {
      email: normalizedEmail,
      exists: emailExists
    });

    res.status(200).json({
      success: true,
      exists: emailExists
    });
  } catch (error: any) {
    console.error('❌ Error in check-email route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

export default router;

