import { SupabaseClient } from '@supabase/supabase-js';

interface StoreBridgingLoanResultsParams {
  supabaseService: SupabaseClient;
  userEmail: string;
  userId?: string | null;
  externalRequestRef: string;
  apiResponse: any;
  bridgingFinanceId?: string | null;
}

interface StoreResult {
  success: boolean;
  searchId: string | null;
  resultsCount: number;
  error: any;
}

/**
 * Helper function to store bridging loan search results in Supabase
 */
export async function storeBridgingLoanResults({
  supabaseService,
  userEmail,
  userId = null,
  externalRequestRef,
  apiResponse,
  bridgingFinanceId = null
}: StoreBridgingLoanResultsParams): Promise<StoreResult> {
  console.log('🔍 storeBridgingLoanResults called with:', {
    hasSupabaseService: !!supabaseService,
    userEmail: userEmail,
    externalRequestRef: externalRequestRef,
    hasApiResponse: !!apiResponse,
    bridgingFinanceId: bridgingFinanceId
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

    // Add bridging_finance_id if provided
    if (bridgingFinanceId) {
      searchData.bridging_finance_id = bridgingFinanceId;
    }

    const { data: searchRecord, error: searchError } = await supabaseService
      .from('bridging_loan_searches')
      .insert(searchData)
      .select()
      .single();

    if (searchError) {
      console.error('❌ Error storing bridging loan search:');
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
    console.log('✅ Stored bridging loan search:', searchId);

    // 2. Store individual loan results if any
    if (resultsCount > 0) {
      const loanResults = resultsArray.map((result: any, index: number) => ({
        search_id: searchId,
        // user_id from logged in user if provided, otherwise NULL (column is nullable)
        user_id: userId || null,
        email: userEmail,
        true_monthly_cost: parseFloat(result.TrueMonthlyCost) || null,
        lender_costs: parseFloat(result.LenderCosts) || null,
        equity_or_deposit: parseFloat(result.EquityOrDeposit) || null,
        profit: parseFloat(result.Profit) || null,
        loan_interest: parseFloat(result.LoanInterest) || null,
        gross_loan_percentage: parseFloat(result.GrossLoanPercentage) || null,
        net_loan_percentage: parseFloat(result.NetLoanPercentage) || null,
        lender_costs_percentage: parseFloat(result.LenderCostsPercentage) || null,
        gross_loan: parseFloat(result.GrossLoan) || null,
        net_loan: parseFloat(result.NetLoan) || null,
        lender_name: result.LenderName || null,
        result_order: index
      }));

      const { error: resultsError } = await supabaseService
        .from('bridging_loan_results')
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
    console.error('❌ Error in storeBridgingLoanResults:', error);
    return {
      success: false,
      error: error,
      searchId: null,
      resultsCount: 0
    };
  }
}
















