import { SupabaseClient } from '@supabase/supabase-js';

interface StoreDevelopmentLoanResultsParams {
  supabaseService: SupabaseClient;
  userEmail: string;
  userId?: string | null;
  externalRequestRef: string;
  apiResponse: any;
  developmentFinanceId?: string | null;
}

interface StoreResult {
  success: boolean;
  searchId: string | null;
  resultsCount: number;
  error: any;
}

/**
 * Helper function to store development loan search results in Supabase
 */
export async function storeDevelopmentLoanResults({
  supabaseService,
  userEmail,
  userId = null,
  externalRequestRef,
  apiResponse,
  developmentFinanceId = null
}: StoreDevelopmentLoanResultsParams): Promise<StoreResult> {
  console.log('🔍 storeDevelopmentLoanResults called with:', {
    hasSupabaseService: !!supabaseService,
    userEmail: userEmail,
    externalRequestRef: externalRequestRef,
    hasApiResponse: !!apiResponse,
    developmentFinanceId: developmentFinanceId
  });

  try {
    // Validate required parameters
    if (!supabaseService) {
      throw new Error('supabaseService is required');
    }
    if (!userEmail) {
      throw new Error('userEmail is required');
    }
    if (!externalRequestRef) {
      throw new Error('externalRequestRef is required');
    }
    if (!apiResponse) {
      throw new Error('apiResponse is required');
    }

    const resultsArray = apiResponse.Results || [];
    const resultsCount = resultsArray.length;
    console.log(`📊 Processing ${resultsCount} loan results for storage`);

    // 1. Store search metadata (using email, user_id from logged in user if provided)
    const searchData: any = {
      // user_id from logged in user if provided, otherwise NULL (column is nullable)
      user_id: userId || null,
      // External references
      external_request_ref: externalRequestRef,
      email: userEmail,
      callback_url: apiResponse.CallBackURL || null,
      result_id: apiResponse.ResultID || null,
      response_info: apiResponse.ResponseInfo || null,
      response_timestamp: apiResponse.ResponseTimeStamp
        ? new Date(apiResponse.ResponseTimeStamp).toISOString()
        : null,
      results_count: resultsCount
    };

    // Add development_finance_id if provided
    if (developmentFinanceId) {
      searchData.development_finance_id = developmentFinanceId;
    }

    const { data: searchRecord, error: searchError } = await supabaseService
      .from('development_loan_searches')
      .insert(searchData)
      .select()
      .single();

    if (searchError) {
      console.error('❌ Error storing development loan search:');
      console.error('❌ Error code:', searchError.code);
      console.error('❌ Error message:', searchError.message);
      console.error('❌ Error details:', searchError.details);
      console.error('❌ Error hint:', searchError.hint);
      console.error('❌ Full error:', JSON.stringify(searchError, null, 2));
      console.error('❌ This might be because:');
      console.error('   1. Migration script not run (user_id is still NOT NULL or email column missing)');
      console.error('   2. Table structure mismatch');
      console.error('   3. Missing required columns');
      return {
        success: false,
        error: searchError.message || searchError,
        searchId: null,
        resultsCount: 0
      };
    }

    console.log('✅ Successfully stored loan search with ID:', searchRecord?.id);

    const searchId = searchRecord.id;
    console.log('✅ Stored development loan search:', searchId);

    // 2. Store individual loan results if any
    if (resultsCount > 0) {
      const loanResults = resultsArray.map((result: any, index: number) => ({
        search_id: searchId,
        // user_id from logged in user if provided, otherwise NULL (column is nullable)
        user_id: userId || null,
        email: userEmail,
        interest_rate: parseFloat(result.InterestRate) || null,
        lender_arrangement_fee: parseFloat(result.LenderArrangementFee) || null,
        lender_exit_fee: parseFloat(result.LenderExitFee) || null,
        total_lender_costs: parseFloat(result.TotalLenderCosts) || null,
        deposit_required: parseFloat(result.DepositRequired) || null,
        profit_forecast: parseFloat(result.ProfitForecast) || null,
        gross_loan: parseFloat(result.GrossLoan) || null,
        net_loan: parseFloat(result.NetLoan) || null,
        lender_name: result.LenderName || null,
        result_order: index
      }));

      const { error: resultsError } = await supabaseService
        .from('development_loan_results')
        .insert(loanResults);

      if (resultsError) {
        console.error('❌ Error storing loan results:');
        console.error('❌ Error code:', resultsError.code);
        console.error('❌ Error message:', resultsError.message);
        console.error('❌ Error details:', resultsError.details);
        console.error('❌ Error hint:', resultsError.hint);
        console.error('❌ Full error:', JSON.stringify(resultsError, null, 2));
        console.error('❌ This might be because:');
        console.error('   1. Migration script not run (user_id is still NOT NULL or email column missing)');
        console.error('   2. Table structure mismatch');
        console.error('   3. Missing required columns');
        return {
          success: false,
          error: resultsError.message || resultsError,
          searchId: searchId,
          resultsCount: 0
        };
      }

      console.log(`✅ Successfully stored ${loanResults.length} loan results`);

      console.log(`✅ Stored ${resultsCount} loan results for search ${searchId}`);
    }

    return {
      success: true,
      error: null,
      searchId: searchId,
      resultsCount: resultsCount
    };

  } catch (error: any) {
    console.error('❌ Error in storeDevelopmentLoanResults:', error);
    return {
      success: false,
      error: error,
      searchId: null,
      resultsCount: 0
    };
  }
}

/**
 * Helper function to link search results with development finance application
 */
export async function linkSearchWithFinanceApplication({
  supabaseService,
  searchId,
  externalRequestRef,
  userId
}: {
  supabaseService: SupabaseClient;
  searchId: string;
  externalRequestRef: string;
  userId: string;
}): Promise<{ success: boolean; developmentFinanceId: string | null; error: any }> {
  try {
    // Find the development finance application
    const { data: financeApp, error: findError } = await supabaseService
      .from('development_finance_applications')
      .select('id')
      .eq('external_request_ref', externalRequestRef)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .single();

    if (findError || !financeApp) {
      console.warn('⚠️ Could not find development finance application:', findError);
      return {
        success: false,
        developmentFinanceId: null,
        error: findError || new Error('Finance application not found')
      };
    }

    // Update the search record with finance app ID
    const { error: updateError } = await supabaseService
      .from('development_loan_searches')
      .update({ development_finance_id: financeApp.id })
      .eq('id', searchId);

    if (updateError) {
      console.error('❌ Error linking search with finance app:', updateError);
      return {
        success: false,
        developmentFinanceId: financeApp.id,
        error: updateError
      };
    }

    console.log('✅ Linked search with finance application:', financeApp.id);
    return {
      success: true,
      developmentFinanceId: financeApp.id,
      error: null
    };

  } catch (error: any) {
    console.error('❌ Error in linkSearchWithFinanceApplication:', error);
    return {
      success: false,
      developmentFinanceId: null,
      error: error
    };
  }
}

/**
 * Helper function to get user ID from JWT token
 */
export async function getUserIdFromToken(
  supabaseService: SupabaseClient,
  jwtToken: string
): Promise<string | null> {
  try {
    if (!jwtToken) {
      return null;
    }

    // Remove 'Bearer ' prefix if present
    const token = jwtToken.startsWith('Bearer ') 
      ? jwtToken.substring(7) 
      : jwtToken;

    const { data: { user }, error } = await supabaseService.auth.getUser(token);
    
    if (error || !user) {
      console.warn('⚠️ Could not get user from token:', error);
      return null;
    }

    return user.id;
  } catch (error) {
    console.error('❌ Error extracting user ID from token:', error);
    return null;
  }
}
















