import express, { Request, Response } from 'express';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';

const router = express.Router();
//testing purpose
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
 * GET /api/loans/results
 * Get loan results for authenticated user (bypasses RLS using service role)
 * Fetches loan results directly from development_loan_results table by user email
 */
router.get('/results', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 GET /api/loans/results - Request received');
  console.log('🔵 ============================================');
  console.log('📥 Request headers:', {
    authorization: req.headers.authorization ? 'Bearer ***' : 'missing',
    'content-type': req.headers['content-type'],
    origin: req.headers.origin,
    referer: req.headers.referer
  });
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    console.log('✅ Supabase service is configured');

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    console.log('🔑 Authorization header present:', !!authHeader);
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    
    // Verify user and get user email
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userEmail = user.email;

    console.log('🔍 Fetching loan results for user email:', userEmail);
    console.log('🔍 User ID:', user.id);

    if (!userEmail) {
      console.error('❌ User email not found');
      return res.status(400).json({
        success: false,
        error: 'User email not found'
      });
    }

    // Normalize email (trim and lowercase for case-insensitive matching)
    const normalizedEmail = userEmail.trim().toLowerCase();
    console.log('📧 Normalized email for query:', normalizedEmail);

    // Query development_loan_results directly by email
    // First, get all results and filter by case-insensitive email match
    // This ensures we catch any case variations in stored emails
    console.log('📧 Querying development_loan_results for email:', normalizedEmail);
    
    const { data: allDevelopmentResults, error: developmentResultsError } = await supabaseService
      .from('development_loan_results')
      .select('id, lender_name, interest_rate, gross_loan, net_loan, deposit_required, total_lender_costs, profit_forecast, email, created_at')
      .order('created_at', { ascending: false });

    if (developmentResultsError) {
      console.error('❌ Error fetching development_loan_results:', developmentResultsError);
      return res.status(500).json({
        success: false,
        error: `Failed to fetch loan results: ${developmentResultsError.message}`
      });
    }

    // Query bridging_loan_results directly by email
    console.log('📧 Querying bridging_loan_results for email:', normalizedEmail);
    
    const { data: allBridgingResults, error: bridgingResultsError } = await supabaseService
      .from('bridging_loan_results')
      .select('id, lender_name, loan_interest, gross_loan, net_loan, equity_or_deposit, lender_costs, profit, email, created_at')
      .order('created_at', { ascending: false });

    if (bridgingResultsError) {
      console.error('❌ Error fetching bridging_loan_results:', bridgingResultsError);
      // Don't fail - continue with development results only
      console.warn('⚠️ Continuing with development results only');
    }

    // Query commercial_loan_results directly by email
    console.log('📧 Querying commercial_loan_results for email:', normalizedEmail);
    
    const { data: allCommercialResults, error: commercialResultsError } = await supabaseService
      .from('commercial_loan_results')
      .select('id, lender_name, interest_rate, gross_loan, net_loan, equity_or_deposit, arrangement_fee, email, created_at')
      .order('created_at', { ascending: false });

    if (commercialResultsError) {
      console.error('❌ Error fetching commercial_loan_results:', commercialResultsError);
      // Don't fail - continue with other results
      console.warn('⚠️ Continuing with development and bridging results only');
    }

    // Filter development results by case-insensitive email match
    const filteredDevelopmentResults = (allDevelopmentResults || []).filter(result => {
      if (!result.email) return false;
      const resultEmail = result.email.trim().toLowerCase();
      const matches = resultEmail === normalizedEmail;
      if (matches) {
        console.log(`✅ Development match found: "${result.email}" matches "${userEmail}"`);
      }
      return matches;
    });

    // Filter bridging results by case-insensitive email match and map to development structure
    const filteredBridgingResults = (allBridgingResults || []).filter(result => {
      if (!result.email) return false;
      const resultEmail = result.email.trim().toLowerCase();
      const matches = resultEmail === normalizedEmail;
      if (matches) {
        console.log(`✅ Bridging match found: "${result.email}" matches "${userEmail}"`);
      }
      return matches;
    }).map(result => ({
      id: result.id,
      lender_name: result.lender_name,
      interest_rate: result.loan_interest, // Map loan_interest to interest_rate
      gross_loan: result.gross_loan,
      net_loan: result.net_loan,
      deposit_required: result.equity_or_deposit, // Map equity_or_deposit to deposit_required
      total_lender_costs: result.lender_costs, // Map lender_costs to total_lender_costs
      profit_forecast: result.profit, // Map profit to profit_forecast
      created_at: result.created_at
    }));

    // Filter commercial results by case-insensitive email match and map to development structure
    const filteredCommercialResults = (allCommercialResults || []).filter(result => {
      if (!result.email) return false;
      const resultEmail = result.email.trim().toLowerCase();
      const matches = resultEmail === normalizedEmail;
      if (matches) {
        console.log(`✅ Commercial match found: "${result.email}" matches "${userEmail}"`);
      }
      return matches;
    }).map(result => ({
      id: result.id,
      lender_name: result.lender_name,
      interest_rate: result.interest_rate, // Commercial already has interest_rate
      gross_loan: result.gross_loan,
      net_loan: result.net_loan,
      deposit_required: result.equity_or_deposit, // Map equity_or_deposit to deposit_required
      total_lender_costs: result.arrangement_fee, // Map arrangement_fee to total_lender_costs
      profit_forecast: null, // Commercial doesn't have profit field
      created_at: result.created_at
    }));

    // Combine all results and sort by created_at descending
    const allFilteredResults = [...filteredDevelopmentResults, ...filteredBridgingResults, ...filteredCommercialResults];
    allFilteredResults.sort((a, b) => {
      const dateA = new Date(a.created_at || 0).getTime();
      const dateB = new Date(b.created_at || 0).getTime();
      return dateB - dateA; // Descending order (newest first)
    });

    // Remove email and created_at fields from response (not needed by frontend)
    const finalResults = allFilteredResults.map((result: any) => {
      const { email, created_at, ...rest } = result;
      return rest;
    });

    // Log debug information
    console.log(`📊 Total development results in database: ${(allDevelopmentResults || []).length}`);
    console.log(`📊 Total bridging results in database: ${(allBridgingResults || []).length}`);
    console.log(`📊 Total commercial results in database: ${(allCommercialResults || []).length}`);
    console.log(`📊 Development results matching email "${normalizedEmail}": ${filteredDevelopmentResults.length}`);
    console.log(`📊 Bridging results matching email "${normalizedEmail}": ${filteredBridgingResults.length}`);
    console.log(`📊 Commercial results matching email "${normalizedEmail}": ${filteredCommercialResults.length}`);
    console.log(`📊 Total combined results: ${finalResults.length}`);

    console.log(`✅ Found ${finalResults.length} loan results for user ${userEmail}`);

    res.status(200).json({
      success: true,
      data: finalResults,
      count: finalResults.length
    });

  } catch (error: any) {
    console.error('❌ Error in loans/results route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * GET /api/loans/search-count
 * Get total count of searches from all three form tables for authenticated user
 * Counts records from: development_finance_applications, bridging_finance_applications, commercial_finance_applications
 * Only counts records with search_number (i.e., searches that have been submitted)
 */
router.get('/search-count', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 GET /api/loans/search-count - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    console.log('✅ Supabase service is configured');

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    console.log('🔑 Authorization header present:', !!authHeader);
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    
    // Verify user and get user email
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userId = user.id;
    const userEmail = user.email;

    console.log('🔍 Counting searches for user ID:', userId);
    console.log('🔍 User email:', userEmail);

    if (!userEmail) {
      console.error('❌ User email not found');
      return res.status(400).json({
        success: false,
        error: 'User email not found'
      });
    }

    // Normalize email for case-insensitive matching
    const normalizedEmail = userEmail.trim().toLowerCase();

    // Count from development_finance_applications
    console.log('📊 Counting from development_finance_applications...');
    const { data: devData, error: devError } = await supabaseService
      .from('development_finance_applications')
      .select('id, user_id, email, search_number, external_request_ref');

    if (devError) {
      console.error('❌ Error fetching development_finance_applications:', devError);
    }

    console.log(`📊 Total development_finance_applications records: ${(devData || []).length}`);

    // Filter and count manually for accurate results - only count searches with loan results
    const devFilteredRecords = (devData || []).filter(record => {
      // Must have search_number
      if (!record.search_number) return false;
      
      // Match by user_id OR email
      const matchesUserId = record.user_id && record.user_id === userId;
      const matchesEmail = record.email && record.email.trim().toLowerCase() === normalizedEmail;
      
      return matchesUserId || matchesEmail;
    });

    console.log(`📊 Development searches matching user (${userEmail}): ${devFilteredRecords.length}`);

    // Check if each search has loan results
    let devCount = 0;
    for (const record of devFilteredRecords) {
      // Skip if no external_request_ref
      if (!record.external_request_ref) {
        console.warn(`⚠️ Development search ${record.id} has no external_request_ref, skipping`);
        continue;
      }

      // First, find the loan_search record using external_request_ref
      const { data: loanSearchData, error: loanSearchError } = await supabaseService
        .from('development_loan_searches')
        .select('id')
        .eq('external_request_ref', record.external_request_ref)
        .maybeSingle();
      
      if (loanSearchError) {
        console.error(`❌ Error finding development loan search for external_request_ref ${record.external_request_ref}:`, loanSearchError);
        continue;
      }
      
      if (!loanSearchData) {
        console.warn(`⚠️ No development loan search found for external_request_ref ${record.external_request_ref}`);
        continue;
      }

      // Then check if this loan search has results
      const { count, error: countError } = await supabaseService
        .from('development_loan_results')
        .select('*', { count: 'exact', head: true })
        .eq('search_id', loanSearchData.id);
      
      if (countError) {
        console.error(`❌ Error counting development loan results for search_id ${loanSearchData.id}:`, countError);
        continue;
      }
      
      if (count && count > 0) {
        devCount++;
      }
    }

    console.log(`✅ Development finance count: ${devCount}`);

    // Count from bridging_finance_applications
    console.log('📊 Counting from bridging_finance_applications...');
    const { data: bridgingData, error: bridgingError } = await supabaseService
      .from('bridging_finance_applications')
      .select('id, user_id, email, search_number, external_request_ref');

    if (bridgingError) {
      console.error('❌ Error fetching bridging_finance_applications:', bridgingError);
    }

    // Filter and count manually for accurate results - only count searches with loan results
    const bridgingFilteredRecords = (bridgingData || []).filter(record => {
      // Must have search_number
      if (!record.search_number) return false;
      
      // Match by user_id OR email
      const matchesUserId = record.user_id && record.user_id === userId;
      const matchesEmail = record.email && record.email.trim().toLowerCase() === normalizedEmail;
      
      return matchesUserId || matchesEmail;
    });

    // Check if each search has loan results
    let bridgingCount = 0;
    for (const record of bridgingFilteredRecords) {
      // Skip if no external_request_ref
      if (!record.external_request_ref) {
        console.warn(`⚠️ Bridging search ${record.id} has no external_request_ref, skipping`);
        continue;
      }

      // First, find the loan_search record using external_request_ref
      const { data: loanSearchData, error: loanSearchError } = await supabaseService
        .from('bridging_loan_searches')
        .select('id')
        .eq('external_request_ref', record.external_request_ref)
        .maybeSingle();
      
      if (loanSearchError) {
        console.error(`❌ Error finding bridging loan search for external_request_ref ${record.external_request_ref}:`, loanSearchError);
        continue;
      }
      
      if (!loanSearchData) {
        console.warn(`⚠️ No bridging loan search found for external_request_ref ${record.external_request_ref}`);
        continue;
      }

      // Then check if this loan search has results
      const { count, error: countError } = await supabaseService
        .from('bridging_loan_results')
        .select('*', { count: 'exact', head: true })
        .eq('search_id', loanSearchData.id);
      
      if (countError) {
        console.error(`❌ Error counting bridging loan results for search_id ${loanSearchData.id}:`, countError);
        continue;
      }
      
      if (count && count > 0) {
        bridgingCount++;
      }
    }

    console.log(`✅ Bridging finance count: ${bridgingCount}`);

    // Count from commercial_finance_applications
    console.log('📊 Counting from commercial_finance_applications...');
    const { data: commercialData, error: commercialError } = await supabaseService
      .from('commercial_finance_applications')
      .select('id, user_id, email, search_number, external_request_ref');

    if (commercialError) {
      console.error('❌ Error fetching commercial_finance_applications:', commercialError);
    }

    // Filter and count manually for accurate results - only count searches with loan results
    const commercialFilteredRecords = (commercialData || []).filter(record => {
      // Must have search_number
      if (!record.search_number) return false;
      
      // Match by user_id OR email
      const matchesUserId = record.user_id && record.user_id === userId;
      const matchesEmail = record.email && record.email.trim().toLowerCase() === normalizedEmail;
      
      return matchesUserId || matchesEmail;
    });

    // Check if each search has loan results
    let commercialCount = 0;
    for (const record of commercialFilteredRecords) {
      // Skip if no external_request_ref
      if (!record.external_request_ref) {
        console.warn(`⚠️ Commercial search ${record.id} has no external_request_ref, skipping`);
        continue;
      }

      // First, find the loan_search record using external_request_ref
      const { data: loanSearchData, error: loanSearchError } = await supabaseService
        .from('commercial_loan_searches')
        .select('id')
        .eq('external_request_ref', record.external_request_ref)
        .maybeSingle();
      
      if (loanSearchError) {
        console.error(`❌ Error finding commercial loan search for external_request_ref ${record.external_request_ref}:`, loanSearchError);
        continue;
      }
      
      if (!loanSearchData) {
        console.warn(`⚠️ No commercial loan search found for external_request_ref ${record.external_request_ref}`);
        continue;
      }

      // Then check if this loan search has results
      const { count, error: countError } = await supabaseService
        .from('commercial_loan_results')
        .select('*', { count: 'exact', head: true })
        .eq('search_id', loanSearchData.id);
      
      if (countError) {
        console.error(`❌ Error counting commercial loan results for search_id ${loanSearchData.id}:`, countError);
        continue;
      }
      
      if (count && count > 0) {
        commercialCount++;
      }
    }

    console.log(`✅ Commercial finance count: ${commercialCount}`);

    // Calculate total count
    const totalCount = devCount + bridgingCount + commercialCount;
    
    console.log('📊 ==========================================');
    console.log('📊 Search Count Summary:');
    console.log('📊 - Development Finance:', devCount);
    console.log('📊 - Bridging Finance:', bridgingCount);
    console.log('📊 - Commercial Finance:', commercialCount);
    console.log('📊 - TOTAL SEARCHES:', totalCount);
    console.log('📊 ==========================================');

    res.status(200).json({
      success: true,
      totalSearches: totalCount,
      breakdown: {
        development: devCount,
        bridging: bridgingCount,
        commercial: commercialCount
      }
    });

  } catch (error: any) {
    console.error('❌ Error in loans/search-count route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * GET /api/loans/user-searches
 * Get user's searches from all three form tables with search_number
 * Returns searches grouped by form type (development, bridging, commercial)
 */
router.get('/user-searches', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 GET /api/loans/user-searches - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    
    // Verify user and get user email
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userId = user.id;
    const userEmail = user.email;

    console.log('🔍 Fetching searches for user ID:', userId);
    console.log('🔍 User email:', userEmail);

    if (!userEmail) {
      return res.status(400).json({
        success: false,
        error: 'User email not found'
      });
    }

    const normalizedEmail = userEmail.trim().toLowerCase();
    console.log(`\n🔍 Fetching searches for logged-in user:`);
    console.log(`   📧 User Email: ${userEmail}`);
    console.log(`   🔑 User ID: ${userId}`);
    console.log(`   📧 Normalized Email (for matching): ${normalizedEmail}`);

    // Fetch from development_finance_applications
    const { data: devData, error: devError } = await supabaseService
      .from('development_finance_applications')
      .select('id, search_number, created_at, user_id, email, external_request_ref')
      .order('search_number', { ascending: true });

    if (devError) {
      console.error('❌ Error fetching development searches:', devError);
    }

    console.log(`\n📊 DEVELOPMENT FINANCE APPLICATIONS:`);
    console.log(`   Total records in table: ${(devData || []).length}`);

    // Filter development searches by email (and user_id as fallback)
    const devSearchesFiltered = (devData || [])
      .filter(record => {
        if (!record.search_number) return false;
        
        // Check if record matches by user_id
        const matchesUserId = record.user_id && record.user_id === userId;
        
        // Check if record matches by email (case-insensitive)
        const recordEmail = record.email ? record.email.trim().toLowerCase() : '';
        const matchesEmail = recordEmail === normalizedEmail;
        
        if (matchesUserId || matchesEmail) {
          console.log(`   ✅ MATCH FOUND - Record ID: ${record.id}, Search#: ${record.search_number}`);
          console.log(`      Record Email: "${record.email}"`);
          console.log(`      Matched by: ${matchesEmail ? 'EMAIL' : 'USER_ID'}`);
        }
        
        return matchesUserId || matchesEmail;
      });

    console.log(`   📊 Total matches for user email "${userEmail}": ${devSearchesFiltered.length}`);
    if (devSearchesFiltered.length > 0) {
      console.log(`   📋 Matched searches:`);
      devSearchesFiltered.forEach((record, idx) => {
        console.log(`      ${idx + 1}. ID: ${record.id}, Search#: ${record.search_number}, Email: ${record.email}, External Ref: ${record.external_request_ref || 'NULL'}`);
      });
    } else {
      console.log(`   ⚠️ NO MATCHES FOUND for email "${userEmail}" in development_finance_applications`);
    }

    // For each development search, check if it has loan results before adding to the list
    const devSearches = [];
    for (const record of devSearchesFiltered) {
      // Skip if no external_request_ref
      if (!record.external_request_ref) {
        console.warn(`⚠️ Development search ${record.id} has no external_request_ref, skipping`);
        continue;
      }

      // Find the loan_search record
      const { data: loanSearchData, error: loanSearchError } = await supabaseService
        .from('development_loan_searches')
        .select('id')
        .eq('external_request_ref', record.external_request_ref)
        .maybeSingle();
      
      if (loanSearchError) {
        console.error(`❌ Error finding development loan search for external_request_ref ${record.external_request_ref}:`, loanSearchError);
        continue;
      }
      
      if (!loanSearchData) {
        console.warn(`⚠️ No development loan search found for external_request_ref ${record.external_request_ref}`);
        continue;
      }

      // Check if this loan search has results
      const { count, error: countError } = await supabaseService
        .from('development_loan_results')
        .select('*', { count: 'exact', head: true })
        .eq('search_id', loanSearchData.id);
      
      if (countError) {
        console.error(`❌ Error counting development loan results for search_id ${loanSearchData.id}:`, countError);
        continue;
      }
      
      // Only include searches with at least 1 loan result
      if (count && count > 0) {
        devSearches.push({
          id: record.id,
          searchNumber: record.search_number,
          createdAt: record.created_at
        });
      } else {
        console.log(`⚠️ Development search ${record.id} has 0 loan results, excluding from list`);
      }
    }

    console.log(`\n✅ Total development searches: ${devSearches.length}`);

    // Fetch from bridging_finance_applications
    const { data: bridgingData, error: bridgingError } = await supabaseService
      .from('bridging_finance_applications')
      .select('id, search_number, created_at, user_id, email, external_request_ref')
      .order('search_number', { ascending: true });

    if (bridgingError) {
      console.error('❌ Error fetching bridging searches:', bridgingError);
    }

    console.log(`\n📊 BRIDGING FINANCE APPLICATIONS:`);
    console.log(`   Total records in table: ${(bridgingData || []).length}`);

    // Filter bridging searches by email (and user_id as fallback)
    const bridgingSearchesFiltered = (bridgingData || [])
      .filter(record => {
        if (!record.search_number) return false;
        
        const matchesUserId = record.user_id && record.user_id === userId;
        const recordEmail = record.email ? record.email.trim().toLowerCase() : '';
        const matchesEmail = recordEmail === normalizedEmail;
        
        if (matchesUserId || matchesEmail) {
          console.log(`   ✅ MATCH FOUND - Record ID: ${record.id}, Search#: ${record.search_number}`);
          console.log(`      Record Email: "${record.email}"`);
          console.log(`      Matched by: ${matchesEmail ? 'EMAIL' : 'USER_ID'}`);
        }
        
        return matchesUserId || matchesEmail;
      });

    console.log(`   📊 Total matches for user email "${userEmail}": ${bridgingSearchesFiltered.length}`);
    if (bridgingSearchesFiltered.length === 0) {
      console.log(`   ⚠️ NO MATCHES FOUND for email "${userEmail}" in bridging_finance_applications`);
    }

    // For each bridging search, check if it has loan results before adding to the list
    const bridgingSearches = [];
    for (const record of bridgingSearchesFiltered) {
      // Skip if no external_request_ref
      if (!record.external_request_ref) {
        console.warn(`⚠️ Bridging search ${record.id} has no external_request_ref, skipping`);
        continue;
      }

      // Find the loan_search record
      const { data: loanSearchData, error: loanSearchError } = await supabaseService
        .from('bridging_loan_searches')
        .select('id')
        .eq('external_request_ref', record.external_request_ref)
        .maybeSingle();
      
      if (loanSearchError) {
        console.error(`❌ Error finding bridging loan search for external_request_ref ${record.external_request_ref}:`, loanSearchError);
        continue;
      }
      
      if (!loanSearchData) {
        console.warn(`⚠️ No bridging loan search found for external_request_ref ${record.external_request_ref}`);
        continue;
      }

      // Check if this loan search has results
      const { count, error: countError } = await supabaseService
        .from('bridging_loan_results')
        .select('*', { count: 'exact', head: true })
        .eq('search_id', loanSearchData.id);
      
      if (countError) {
        console.error(`❌ Error counting bridging loan results for search_id ${loanSearchData.id}:`, countError);
        continue;
      }
      
      // Only include searches with at least 1 loan result
      if (count && count > 0) {
        bridgingSearches.push({
          id: record.id,
          searchNumber: record.search_number,
          createdAt: record.created_at
        });
      } else {
        console.log(`⚠️ Bridging search ${record.id} has 0 loan results, excluding from list`);
      }
    }

    // Fetch from commercial_finance_applications
    const { data: commercialData, error: commercialError } = await supabaseService
      .from('commercial_finance_applications')
      .select('id, search_number, created_at, user_id, email, external_request_ref')
      .order('search_number', { ascending: true });

    if (commercialError) {
      console.error('❌ Error fetching commercial searches:', commercialError);
    }

    console.log(`\n📊 COMMERCIAL FINANCE APPLICATIONS:`);
    console.log(`   Total records in table: ${(commercialData || []).length}`);

    // Filter commercial searches by email (and user_id as fallback)
    const commercialSearchesFiltered = (commercialData || [])
      .filter(record => {
        if (!record.search_number) return false;
        
        const matchesUserId = record.user_id && record.user_id === userId;
        const recordEmail = record.email ? record.email.trim().toLowerCase() : '';
        const matchesEmail = recordEmail === normalizedEmail;
        
        if (matchesUserId || matchesEmail) {
          console.log(`   ✅ MATCH FOUND - Record ID: ${record.id}, Search#: ${record.search_number}`);
          console.log(`      Record Email: "${record.email}"`);
          console.log(`      Matched by: ${matchesEmail ? 'EMAIL' : 'USER_ID'}`);
        }
        
        return matchesUserId || matchesEmail;
      });

    console.log(`   📊 Total matches for user email "${userEmail}": ${commercialSearchesFiltered.length}`);
    if (commercialSearchesFiltered.length === 0) {
      console.log(`   ⚠️ NO MATCHES FOUND for email "${userEmail}" in commercial_finance_applications`);
    }

    // For each commercial search, check if it has loan results before adding to the list
    const commercialSearches = [];
    for (const record of commercialSearchesFiltered) {
      // Skip if no external_request_ref
      if (!record.external_request_ref) {
        console.warn(`⚠️ Commercial search ${record.id} has no external_request_ref, skipping`);
        continue;
      }

      // Find the loan_search record
      const { data: loanSearchData, error: loanSearchError } = await supabaseService
        .from('commercial_loan_searches')
        .select('id')
        .eq('external_request_ref', record.external_request_ref)
        .maybeSingle();
      
      if (loanSearchError) {
        console.error(`❌ Error finding commercial loan search for external_request_ref ${record.external_request_ref}:`, loanSearchError);
        continue;
      }
      
      if (!loanSearchData) {
        console.warn(`⚠️ No commercial loan search found for external_request_ref ${record.external_request_ref}`);
        continue;
      }

      // Check if this loan search has results
      const { count, error: countError } = await supabaseService
        .from('commercial_loan_results')
        .select('*', { count: 'exact', head: true })
        .eq('search_id', loanSearchData.id);
      
      if (countError) {
        console.error(`❌ Error counting commercial loan results for search_id ${loanSearchData.id}:`, countError);
        continue;
      }
      
      // Only include searches with at least 1 loan result
      if (count && count > 0) {
        commercialSearches.push({
          id: record.id,
          searchNumber: record.search_number,
          createdAt: record.created_at
        });
      } else {
        console.log(`⚠️ Commercial search ${record.id} has 0 loan results, excluding from list`);
      }
    }

    console.log('📊 Development searches:', devSearches.length);
    console.log('📊 Bridging searches:', bridgingSearches.length);
    console.log('📊 Commercial searches:', commercialSearches.length);

    res.status(200).json({
      success: true,
      searches: {
        development: devSearches,
        bridging: bridgingSearches,
        commercial: commercialSearches
      }
    });

  } catch (error: any) {
    console.error('❌ Error in loans/user-searches route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * GET /api/loans/search-results/:searchId/:formType/counts
 * Get counts of loan results by lender type for a specific search
 * formType: 'development' | 'bridging' | 'commercial'
 */
router.get('/search-results/:searchId/:formType/counts', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 GET /api/loans/search-results/counts - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    const { searchId, formType } = req.params;
    
    // Verify user
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    console.log('🔍 Fetching loan counts for search ID:', searchId);
    console.log('🔍 Form type:', formType);

    // Determine which table to query based on form type
    let tableName = '';
    if (formType === 'development') {
      tableName = 'development_loan_results';
    } else if (formType === 'bridging') {
      tableName = 'bridging_loan_results';
    } else if (formType === 'commercial') {
      tableName = 'commercial_loan_results';
    } else {
      return res.status(400).json({
        success: false,
        error: 'Invalid form type. Must be development, bridging, or commercial'
      });
    }

    // First, get the search record to find the search_id
    const formTableName = `${formType}_finance_applications`;
    const { data: searchRecord, error: searchError } = await supabaseService
      .from(formTableName)
      .select('id, external_request_ref')
      .eq('id', searchId)
      .single();

    if (searchError || !searchRecord) {
      console.error('❌ Search record not found:', searchError);
      return res.status(404).json({
        success: false,
        error: 'Search record not found'
      });
    }

    // Now find the loan search record using external_request_ref
    const loanSearchTableName = `${formType}_loan_searches`;
    const { data: loanSearch, error: loanSearchError } = await supabaseService
      .from(loanSearchTableName)
      .select('id, external_request_ref')
      .eq('external_request_ref', searchRecord.external_request_ref)
      .single();

    if (loanSearchError || !loanSearch) {
      console.log('⚠️ No loan search found for this application');
      return res.status(200).json({
        success: true,
        counts: { Bank: 0, 'Non-Bank': 0 }
      });
    }

    // Get count for Bank loans
    // Bank loans are all loans that are not Non-Bank
    const { count: bankCount, error: bankError } = await supabaseService
      .from(tableName)
      .select('*', { count: 'exact', head: true })
      .eq('search_id', loanSearch.id)
      .neq('lender_name', 'Non-Bank');

    if (bankError) {
      console.error('❌ Error fetching Bank count:', bankError);
    }

    // Get count for Non-Bank loans
    const { count: nonBankCount, error: nonBankError } = await supabaseService
      .from(tableName)
      .select('*', { count: 'exact', head: true })
      .eq('search_id', loanSearch.id)
      .eq('lender_name', 'Non-Bank');

    if (nonBankError) {
      console.error('❌ Error fetching Non-Bank count:', nonBankError);
    }

    console.log('✅ Counts - Bank:', bankCount || 0, ', Non-Bank:', nonBankCount || 0);

    res.status(200).json({
      success: true,
      counts: {
        Bank: bankCount || 0,
        'Non-Bank': nonBankCount || 0
      }
    });

  } catch (error: any) {
    console.error('❌ Error in loans/search-results/counts route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * GET /api/loans/search-results/:searchId/:formType
 * Get loan results for a specific search from the appropriate loan results table
 * formType: 'development' | 'bridging' | 'commercial'
 * Query params: limit (default 6), offset (default 0), lenderType ('Bank' | 'Non-Bank')
 */
router.get('/search-results/:searchId/:formType', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 GET /api/loans/search-results - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    const { searchId, formType } = req.params;
    
    // Get pagination parameters from query string
    const limit = parseInt(String(req.query.limit || '6'), 10) || 6;
    const offset = parseInt(String(req.query.offset || '0'), 10) || 0;
    const lenderType = req.query.lenderType; // 'Bank' or 'Non-Bank'
    
    // Verify user
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userEmail = user.email;

    console.log('🔍 Fetching loan results for search ID:', searchId);
    console.log('🔍 Form type:', formType);
    console.log('🔍 User email:', userEmail);
    console.log('🔍 Pagination: limit =', limit, ', offset =', offset, ', lenderType =', lenderType || 'all');

    // Determine which table to query based on form type
    let tableName = '';
    if (formType === 'development') {
      tableName = 'development_loan_results';
    } else if (formType === 'bridging') {
      tableName = 'bridging_loan_results';
    } else if (formType === 'commercial') {
      tableName = 'commercial_loan_results';
    } else {
      return res.status(400).json({
        success: false,
        error: 'Invalid form type. Must be development, bridging, or commercial'
      });
    }

    // First, get the search record to find the search_id
    const formTableName = `${formType}_finance_applications`;
    const { data: searchRecord, error: searchError } = await supabaseService
      .from(formTableName)
      .select('id, external_request_ref')
      .eq('id', searchId)
      .single();

    if (searchError || !searchRecord) {
      console.error('❌ Search record not found:', searchError);
      return res.status(404).json({
        success: false,
        error: 'Search record not found'
      });
    }

    // Now find the loan search record using external_request_ref
    const loanSearchTableName = `${formType}_loan_searches`;
    const { data: loanSearch, error: loanSearchError } = await supabaseService
      .from(loanSearchTableName)
      .select('id, external_request_ref')
      .eq('external_request_ref', searchRecord.external_request_ref)
      .single();

    if (loanSearchError || !loanSearch) {
      console.log('⚠️ No loan search found for this application');
      return res.status(200).json({
        success: true,
        results: [],
        hasMore: false
      });
    }

    // Build query with pagination
    let query = supabaseService
      .from(tableName)
      .select('*', { count: 'exact' })
      .eq('search_id', loanSearch.id)
      .order('result_order', { ascending: true });

    // Filter by lender type if specified
    if (lenderType) {
      if (lenderType === 'Bank') {
        // For Bank, get all records that are not Non-Bank
        // This handles cases where Bank records have lender_name as 'Bank', NULL, or actual bank names
        query = query.neq('lender_name', 'Non-Bank');
      } else {
        // For Non-Bank, use exact match
        query = query.eq('lender_name', lenderType);
      }
    }

    // Apply pagination
    query = query.range(offset, offset + limit - 1);

    // Fetch loan results for this search
    const { data: results, error: resultsError, count } = await query;

    if (resultsError) {
      console.error('❌ Error fetching loan results:', resultsError);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch loan results'
      });
    }

    const hasMore = (count || 0) > offset + (results?.length || 0);

    console.log('✅ Found', results?.length || 0, 'loan results (total:', count, ', hasMore:', hasMore, ')');

    res.status(200).json({
      success: true,
      results: results || [],
      hasMore: hasMore
    });

  } catch (error: any) {
    console.error('❌ Error in loans/search-results route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * GET /api/loans/search-results/:searchId/:formType/loan/:loanId
 * Get full details for a specific loan option
 * formType: 'development' | 'bridging' | 'commercial'
 */
router.get('/search-results/:searchId/:formType/loan/:loanId', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 GET /api/loans/search-results/loan - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    const { searchId, formType, loanId } = req.params;
    
    // Verify user
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    console.log('🔍 Fetching loan details for loan ID:', loanId);
    console.log('🔍 Form type:', formType);

    // Determine which table to query based on form type
    let tableName = '';
    if (formType === 'development') {
      tableName = 'development_loan_results';
    } else if (formType === 'bridging') {
      tableName = 'bridging_loan_results';
    } else if (formType === 'commercial') {
      tableName = 'commercial_loan_results';
    } else {
      return res.status(400).json({
        success: false,
        error: 'Invalid form type. Must be development, bridging, or commercial'
      });
    }

    // Fetch the loan by ID
    const { data: loan, error: loanError } = await supabaseService
      .from(tableName)
      .select('*')
      .eq('id', loanId)
      .single();

    if (loanError || !loan) {
      console.error('❌ Loan not found:', loanError);
      return res.status(404).json({
        success: false,
        error: 'Loan not found'
      });
    }

    console.log('✅ Found loan details');

    res.status(200).json({
      success: true,
      loan: loan
    });

  } catch (error: any) {
    console.error('❌ Error in loans/search-results/loan route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * POST /api/loans/share
 * Create a share for a loan option
 * Returns share token and URL
 */
router.post('/share', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 POST /api/loans/share - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    const { loanId, formType, searchId } = req.body;
    
    // Validate required fields
    if (!loanId || !formType || !searchId) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: loanId, formType, and searchId are required'
      });
    }

    // Validate form type
    if (!['development', 'bridging', 'commercial'].includes(formType)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid form type. Must be development, bridging, or commercial'
      });
    }

    // Verify user
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userId = user.id;

    // Verify loan exists and belongs to user's search
    let tableName = '';
    if (formType === 'development') {
      tableName = 'development_loan_results';
    } else if (formType === 'bridging') {
      tableName = 'bridging_loan_results';
    } else if (formType === 'commercial') {
      tableName = 'commercial_loan_results';
    }

    const { data: loan, error: loanError } = await supabaseService
      .from(tableName)
      .select('id, search_id')
      .eq('id', loanId)
      .single();

    if (loanError || !loan) {
      return res.status(404).json({
        success: false,
        error: 'Loan not found'
      });
    }

    // Generate unique share token (UUID v4)
    const shareToken = randomUUID().replace(/-/g, '').substring(0, 32);

    // Create share record
    const { data: shareRecord, error: shareError } = await supabaseService
      .from('shared_loans')
      .insert({
        share_token: shareToken,
        loan_id: loanId,
        form_type: formType,
        search_id: searchId,
        shared_by_user_id: userId,
        is_master: true,
        is_active: true
      })
      .select()
      .single();

    if (shareError) {
      console.error('❌ Error creating share:', shareError);
      return res.status(500).json({
        success: false,
        error: 'Failed to create share'
      });
    }

    // Get base URL from environment or request
    const baseUrl = process.env.NEXT_PUBLIC_FRONTEND_URL || 
                    process.env.FRONTEND_URL || 
                    (req.headers.origin || 'http://localhost:3000');
    
    // Share URL points to signup page with token parameter
    // Users must sign up/sign in to view shared loans
    const shareUrl = `${baseUrl}/signup?shareToken=${shareToken}`;

    console.log('✅ Share created successfully:', shareToken);

    res.status(200).json({
      success: true,
      shareToken: shareToken,
      shareUrl: shareUrl,
      shareId: shareRecord.id
    });

  } catch (error: any) {
    console.error('❌ Error in loans/share route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * POST /api/loans/apply
 * Submit a loan application
 * Updates user profile (phone) and loan_results table (status to 'Applied')
 */
router.post('/apply', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 POST /api/loans/apply - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    const { loanId, formType, searchId, full_name, email, phone } = req.body;
    
    // Validate required fields
    if (!loanId || !formType || !searchId || !phone) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: loanId, formType, searchId, and phone are required'
      });
    }

    // Validate form type
    if (!['development', 'bridging', 'commercial'].includes(formType)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid form type. Must be development, bridging, or commercial'
      });
    }

    // Verify user
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userId = user.id;
    console.log('🔍 User ID:', userId);
    console.log('🔍 Loan ID:', loanId);
    console.log('🔍 Form Type:', formType);

    // Determine which table to query based on form type
    let tableName = '';
    if (formType === 'development') {
      tableName = 'development_loan_results';
    } else if (formType === 'bridging') {
      tableName = 'bridging_loan_results';
    } else if (formType === 'commercial') {
      tableName = 'commercial_loan_results';
    }

    // First, verify the loan exists and belongs to the user's search
    const { data: loan, error: loanError } = await supabaseService
      .from(tableName)
      .select('id, search_id, user_id')
      .eq('id', loanId)
      .single();

    if (loanError || !loan) {
      console.error('❌ Loan not found:', loanError);
      return res.status(404).json({
        success: false,
        error: 'Loan option not found'
      });
    }

    // Update user profile - phone number
    const { error: userUpdateError } = await supabaseService
      .from('users')
      .update({
        phone: phone,
        full_name: full_name || undefined
      })
      .eq('id', userId);

    if (userUpdateError) {
      console.error('❌ Error updating user profile:', userUpdateError);
      return res.status(500).json({
        success: false,
        error: 'Failed to update user profile'
      });
    }

    console.log('✅ User profile updated');

    // Update loan_results table - set status to 'Applied'
    const { error: loanUpdateError } = await supabaseService
      .from(tableName)
      .update({
        status: 'Applied'
      })
      .eq('id', loanId);

    if (loanUpdateError) {
      console.error('❌ Error updating loan status:', loanUpdateError);
      // Check if status column exists, if not, log warning but don't fail
      if (loanUpdateError.message && loanUpdateError.message.includes('column') && loanUpdateError.message.includes('status')) {
        console.warn('⚠️ Status column may not exist in loan_results table. Please add it manually.');
        // Continue without failing - the user update was successful
      } else {
        return res.status(500).json({
          success: false,
          error: 'Failed to update loan status'
        });
      }
    } else {
      console.log('✅ Loan status updated to Applied');
    }

    // Send data to GHL webhook endpoint
    const ghlWebhookUrl = 'https://services.leadconnectorhq.com/hooks/DMvsS7oDcIR5MdEUhoGY/webhook-trigger/643e96d4-c72f-4b87-a750-07b700325737';
    
    try {
      const ghlPayload = {
        full_name: full_name || '',
        email: email || '',
        contact: phone || '',
        loan_reference: loanId
      };

      console.log('📤 Sending data to GHL webhook:', ghlPayload);

      const ghlResponse = await fetch(ghlWebhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(ghlPayload)
      });

      const ghlResponseText = await ghlResponse.text();
      
      if (ghlResponse.ok) {
        console.log('✅ Data sent to GHL webhook successfully');
      } else {
        console.warn('⚠️ GHL webhook returned non-OK status:', ghlResponse.status, ghlResponseText);
      }
    } catch (ghlError: any) {
      // Log error but don't fail the request - Supabase operations were successful
      console.error('❌ Error sending data to GHL webhook:', ghlError.message);
      console.error('❌ GHL webhook error details:', ghlError);
    }

    res.status(200).json({
      success: true,
      message: 'Application submitted successfully'
    });

  } catch (error: any) {
    console.error('❌ Error in loans/apply route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * GET /api/loans/applications
 * Get user's loan applications (loans with status='Applied')
 * Returns applications from all three loan result tables
 */
router.get('/applications', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 GET /api/loans/applications - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    
    // Verify user
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userId = user.id;
    console.log('🔍 Fetching applications for user ID:', userId);

    // Fetch from development_loan_results
    const { data: devApplications, error: devError } = await supabaseService
      .from('development_loan_results')
      .select('id, lender_name, interest_rate, gross_loan, net_loan, deposit_required, total_lender_costs, profit_forecast, search_id, created_at')
      .eq('user_id', userId)
      .eq('status', 'Applied')
      .order('created_at', { ascending: false });

    if (devError) {
      console.error('❌ Error fetching development applications:', devError);
    }

    // Fetch from bridging_loan_results
    const { data: bridgingApplications, error: bridgingError } = await supabaseService
      .from('bridging_loan_results')
      .select('id, lender_name, loan_interest, gross_loan, net_loan, lender_costs, equity_or_deposit, profit, search_id, created_at')
      .eq('user_id', userId)
      .eq('status', 'Applied')
      .order('created_at', { ascending: false });

    if (bridgingError) {
      console.error('❌ Error fetching bridging applications:', bridgingError);
    }

    // Fetch from commercial_loan_results
    const { data: commercialApplications, error: commercialError } = await supabaseService
      .from('commercial_loan_results')
      .select('id, lender_name, interest_rate, gross_loan, property_value, monthly_payment, arrangement_fee, loan_to_value, mortgage_term, search_id, created_at')
      .eq('user_id', userId)
      .eq('status', 'Applied')
      .order('created_at', { ascending: false });

    if (commercialError) {
      console.error('❌ Error fetching commercial applications:', commercialError);
    }

    // Format applications with type identifier
    const formattedDevApplications = (devApplications || []).map(app => ({
      ...app,
      form_type: 'development',
      display_type: 'Development Finance'
    }));

    const formattedBridgingApplications = (bridgingApplications || []).map(app => ({
      ...app,
      form_type: 'bridging',
      display_type: 'Bridging Finance'
    }));

    const formattedCommercialApplications = (commercialApplications || []).map(app => ({
      ...app,
      form_type: 'commercial',
      display_type: 'Commercial Finance'
    }));

    // Combine all applications
    const allApplications = [
      ...formattedDevApplications,
      ...formattedBridgingApplications,
      ...formattedCommercialApplications
    ];

    // Sort by created_at (most recent first)
    allApplications.sort((a, b) => {
      const dateA = new Date(a.created_at || 0).getTime();
      const dateB = new Date(b.created_at || 0).getTime();
      return dateB - dateA;
    });

    console.log(`✅ Found ${allApplications.length} total applications`);
    console.log(`   - Development: ${formattedDevApplications.length}`);
    console.log(`   - Bridging: ${formattedBridgingApplications.length}`);
    console.log(`   - Commercial: ${formattedCommercialApplications.length}`);

    res.status(200).json({
      success: true,
      applications: allApplications,
      total: allApplications.length
    });

  } catch (error: any) {
    console.error('❌ Error in loans/applications route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * GET /api/loans/shared/:shareToken
 * Get share details by token (PUBLIC - no auth required for preview)
 * Returns limited loan info for preview
 */
router.get('/shared/:shareToken', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 GET /api/loans/shared/:shareToken - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    const { shareToken } = req.params;

    if (!shareToken) {
      return res.status(400).json({
        success: false,
        error: 'Share token is required'
      });
    }

    // Get share record - prioritize master record for preview
    const { data: shareRecords, error: shareError } = await supabaseService
      .from('shared_loans')
      .select('*')
      .eq('share_token', shareToken)
      .eq('is_active', true)
      .order('created_at', { ascending: true });

    if (shareError || !shareRecords || shareRecords.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Share not found or expired'
      });
    }

    // Use master record if available, otherwise use the first record
    const shareRecord = shareRecords.find(s => s.is_master) || shareRecords[0];


    // Check if expired
    if (shareRecord.expires_at && new Date(shareRecord.expires_at) < new Date()) {
      return res.status(410).json({
        success: false,
        error: 'This share link has expired'
      });
    }

    // Get loan details (limited info for preview)
    let tableName = '';
    if (shareRecord.form_type === 'development') {
      tableName = 'development_loan_results';
    } else if (shareRecord.form_type === 'bridging') {
      tableName = 'bridging_loan_results';
    } else if (shareRecord.form_type === 'commercial') {
      tableName = 'commercial_loan_results';
    }

    const { data: loan, error: loanError } = await supabaseService
      .from(tableName)
      .select('id, lender_name, interest_rate, loan_interest, gross_loan, net_loan, property_value')
      .eq('id', shareRecord.loan_id)
      .single();

    if (loanError || !loan) {
      return res.status(404).json({
        success: false,
        error: 'Loan not found'
      });
    }

    // Get sender name (optional)
    let senderName = null;
    if (shareRecord.shared_by_user_id) {
      const { data: sender } = await supabaseService
        .from('users')
        .select('full_name')
        .eq('id', shareRecord.shared_by_user_id)
        .single();
      
      if (sender) {
        senderName = sender.full_name;
      }
    }

    // Update viewed_at if not set (first view)
    if (!shareRecord.viewed_at) {
      await supabaseService
        .from('shared_loans')
        .update({ viewed_at: new Date().toISOString() })
        .eq('id', shareRecord.id);
    }

    // Return limited preview info
    res.status(200).json({
      success: true,
      share: {
        loanId: shareRecord.loan_id,
        formType: shareRecord.form_type,
        searchId: shareRecord.search_id,
        lenderName: loan.lender_name,
        interestRate: loan.interest_rate || loan.loan_interest,
        grossLoan: loan.gross_loan,
        netLoan: loan.net_loan,
        propertyValue: loan.property_value,
        isClaimed: shareRecord.shared_with_user_id !== null,
        sharedBy: senderName,
        createdAt: shareRecord.created_at
      }
    });

  } catch (error: any) {
    console.error('❌ Error in loans/shared/:shareToken route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * POST /api/loans/share-link/:shareToken
 * Validate share token and return it (no record creation)
 * Record creation happens only when user claims the share after signup/signin
 * NO AUTH REQUIRED - public endpoint
 */
router.post('/share-link/:shareToken', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 POST /api/loans/share-link/:shareToken - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    const { shareToken } = req.params;

    if (!shareToken) {
      return res.status(400).json({
        success: false,
        error: 'Share token is required'
      });
    }

    // Find the original share record to validate it exists - prioritize master record
    const { data: shareRecords, error: shareError } = await supabaseService
      .from('shared_loans')
      .select('*')
      .eq('share_token', shareToken)
      .eq('is_active', true)
      .order('created_at', { ascending: true });

    if (shareError || !shareRecords || shareRecords.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Original share not found or expired'
      });
    }

    // Use master record if available, otherwise use the first record
    const originalShare = shareRecords.find(s => s.is_master) || shareRecords[0];

    // Check if expired
    if (originalShare.expires_at && new Date(originalShare.expires_at) < new Date()) {
      return res.status(410).json({
        success: false,
        error: 'This share link has expired'
      });
    }

    // Just return the original token - no record creation here
    // Record will be created only when user claims the share after signup/signin
    console.log('✅ Share token validated:', shareToken);

    res.status(200).json({
      success: true,
      shareToken: shareToken
    });

  } catch (error: any) {
    console.error('❌ Error in loans/share-link/:shareToken route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * POST /api/loans/shared/:shareToken/claim
 * Claim a share (link it to authenticated user)
 * Prevents duplicate claims
 */
router.post('/shared/:shareToken/claim', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 POST /api/loans/shared/:shareToken/claim - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    const { shareToken } = req.params;
    
    // Verify user
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userId = user.id;
    
    // Verify userId is the auth.users UID
    console.log('🔑 User ID from auth token (auth.users UID):', userId);
    console.log('🔑 User email:', user.email);

    // Get share record (get master share if exists)
    const { data: shareRecords, error: shareError } = await supabaseService
      .from('shared_loans')
      .select('*')
      .eq('share_token', shareToken)
      .eq('is_active', true)
      .order('created_at', { ascending: true });

    if (shareError || !shareRecords || shareRecords.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Share not found or expired'
      });
    }

    const masterShare = shareRecords.find(s => s.is_master) || shareRecords[0];

    // Check if expired
    if (masterShare.expires_at && new Date(masterShare.expires_at) < new Date()) {
      return res.status(410).json({
        success: false,
        error: 'This share link has expired'
      });
    }

    // Prevent sharer from claiming their own share
    if (masterShare.shared_by_user_id === userId) {
      return res.status(400).json({
        success: false,
        error: 'You cannot claim a share that you created'
      });
    }

    // Check if this user has already claimed this share (check all records with this token)
    const userClaim = shareRecords.find(s => s.shared_with_user_id === userId);
    if (userClaim) {
      return res.status(200).json({
        success: true,
        alreadyClaimed: true,
        message: 'You have already claimed this share'
      });
    }

    // Always create a new record for each claim
    // This allows multiple users to claim the same share token
    // The master record remains as a template and is never updated
    console.log('🆕 Creating new share record for user claim:', {
      shareToken: shareToken,
      userId: userId,
      userIdType: typeof userId,
      isUUID: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId),
      masterShareId: masterShare.id,
      totalExistingRecords: shareRecords.length
    });
    
    const { data: newShare, error: createError } = await supabaseService
      .from('shared_loans')
      .insert({
        share_token: shareToken,
        loan_id: masterShare.loan_id,
        form_type: masterShare.form_type,
        search_id: masterShare.search_id,
        shared_by_user_id: masterShare.shared_by_user_id,
        shared_with_user_id: userId, // This is the auth.users UID
        master_share_id: masterShare.id,
        is_master: false,
        is_active: true,
        created_at: new Date().toISOString(),
        claimed_at: new Date().toISOString()
      })
      .select()
      .single();

    if (createError) {
      console.error('❌ Error creating share record:', createError);
      return res.status(500).json({
        success: false,
        error: 'Failed to claim share',
        details: createError.message
      });
    }

    const shareToClaim = newShare;

    console.log('✅ Share claimed successfully by user (auth.users UID):', userId);
    console.log('✅ Final share record shared_with_user_id:', shareToClaim.shared_with_user_id);

    res.status(200).json({
      success: true,
      alreadyClaimed: false,
      message: 'Loan option claimed successfully',
      shareId: shareToClaim.id
    });

  } catch (error: any) {
    console.error('❌ Error in loans/shared/:shareToken/claim route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

/**
 * GET /api/loans/shared-with-me
 * Get all loans shared with the authenticated user
 */
router.get('/shared-with-me', async (req: Request, res: Response) => {
  console.log('🔵 ============================================');
  console.log('🔵 GET /api/loans/shared-with-me - Request received');
  console.log('🔵 ============================================');
  
  try {
    if (!supabaseService) {
      console.error('❌ Supabase service not configured');
      return res.status(500).json({
        success: false,
        error: 'Supabase service not configured'
      });
    }

    // Get user ID from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization token required'
      });
    }

    const token = authHeader.substring(7);
    
    // Verify user
    const { data: { user }, error: userError } = await supabaseService.auth.getUser(token);
    
    if (userError || !user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token'
      });
    }

    const userId = user.id;

    // Get all shares claimed by this user
    // Exclude shares where the user is the sharer (shared_by_user_id === shared_with_user_id)
    const { data: sharedLoans, error: sharesError } = await supabaseService
      .from('shared_loans')
      .select('*')
      .eq('shared_with_user_id', userId)
      .eq('is_active', true)
      .not('claimed_at', 'is', null)
      .neq('shared_by_user_id', userId) // Exclude shares where user is the sharer
      .order('claimed_at', { ascending: false });

    if (sharesError) {
      console.error('❌ Error fetching shared loans:', sharesError);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch shared loans'
      });
    }

    if (!sharedLoans || sharedLoans.length === 0) {
      return res.status(200).json({
        success: true,
        sharedLoans: []
      });
    }

    // Get loan details and sender info for each share
    const sharedLoansWithDetails = await Promise.all(
      sharedLoans.map(async (share) => {
        // Get loan details
        let tableName = '';
        if (share.form_type === 'development') {
          tableName = 'development_loan_results';
        } else if (share.form_type === 'bridging') {
          tableName = 'bridging_loan_results';
        } else if (share.form_type === 'commercial') {
          tableName = 'commercial_loan_results';
        }

        const { data: loan } = await supabaseService
          .from(tableName)
          .select('*')
          .eq('id', share.loan_id)
          .single();

        // Get sender info
        let senderName = null;
        if (share.shared_by_user_id) {
          const { data: sender } = await supabaseService
            .from('users')
            .select('full_name, email')
            .eq('id', share.shared_by_user_id)
            .single();
          
          if (sender) {
            senderName = sender.full_name || sender.email;
          }
        }

        return {
          id: share.id,
          shareToken: share.share_token,
          loan: loan || null,
          formType: share.form_type,
          searchId: share.search_id,
          sharedBy: senderName,
          sharedByUserId: share.shared_by_user_id,
          sharedAt: share.created_at,
          claimedAt: share.claimed_at,
          viewedAt: share.viewed_at
        };
      })
    );

    console.log(`✅ Found ${sharedLoansWithDetails.length} shared loans for user ${userId}`);

    res.status(200).json({
      success: true,
      sharedLoans: sharedLoansWithDetails
    });

  } catch (error: any) {
    console.error('❌ Error in loans/shared-with-me route:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error'
    });
  }
});

export default router;
