import { SupabaseClient } from '@supabase/supabase-js';

interface StoreCommercialLoanResultsParams {
  supabaseService: SupabaseClient;
  userEmail: string;
  userId?: string | null;
  externalRequestRef: string;
  apiResponse: any;
  commercialFinanceId?: string | null;
}

interface StoreResult {
  success: boolean;
  searchId: string | null;
  resultsCount: number;
  error: any;
}

/**
 * Helper function to store commercial loan search results in Supabase
 */
export async function storeCommercialLoanResults({
  supabaseService,
  userEmail,
  userId = null,
  externalRequestRef,
  apiResponse,
  commercialFinanceId = null
}: StoreCommercialLoanResultsParams): Promise<StoreResult> {
  console.log('🔍 storeCommercialLoanResults called with:', {
    hasSupabaseService: !!supabaseService,
    userEmail: userEmail,
    externalRequestRef: externalRequestRef,
    hasApiResponse: !!apiResponse,
    commercialFinanceId: commercialFinanceId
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

    // Extract Results array - ensure we get it correctly
    let resultsArray: any[] = [];
    if (apiResponse && apiResponse.Results) {
      resultsArray = Array.isArray(apiResponse.Results) ? apiResponse.Results : [];
    } else if (Array.isArray(apiResponse)) {
      resultsArray = apiResponse;
    }
    
    const resultsCount = resultsArray.length;
    console.log(`📊 Processing ${resultsCount} loan results for storage`);
    console.log(`📊 Results array type:`, Array.isArray(resultsArray) ? 'array' : typeof resultsArray);
    console.log(`📊 Results array length:`, resultsArray.length);
    console.log(`📊 Results array actual count:`, resultsArray.length);
    console.log(`📊 First result sample:`, resultsArray[0] ? JSON.stringify(resultsArray[0]).substring(0, 200) : 'N/A');
    console.log(`📊 Last result sample:`, resultsArray[resultsArray.length - 1] ? JSON.stringify(resultsArray[resultsArray.length - 1]).substring(0, 200) : 'N/A');
    console.log(`📊 All result indices:`, resultsArray.map((_, i) => i).join(', '));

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

    // Add commercial_finance_id if provided
    if (commercialFinanceId) {
      searchData.commercial_finance_id = commercialFinanceId;
    }

    const { data: searchRecord, error: searchError } = await supabaseService
      .from('commercial_loan_searches')
      .insert(searchData)
      .select()
      .single();

    if (searchError) {
      console.error('❌ Error storing commercial loan search:');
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
    console.log('✅ Stored commercial loan search:', searchId);

    // 2. Store individual loan results if any
    if (resultsCount > 0) {
      console.log(`📊 Mapping ${resultsArray.length} results for storage...`);
      console.log(`📊 Starting to map results from index 0 to ${resultsArray.length - 1}`);
      
      const loanResults: any[] = [];
      for (let index = 0; index < resultsArray.length; index++) {
        const result = resultsArray[index];
        if (!result) {
          console.warn(`⚠️ Result at index ${index} is null/undefined, skipping`);
          continue;
        }
        
        try {
          const loanResult = {
            search_id: searchId,
            // user_id from logged in user if provided, otherwise NULL (column is nullable)
            user_id: userId || null,
            email: userEmail,
            true_monthly_cost: parseFloat(result.TrueMonthlyCost) || null,
            equity_or_deposit: parseFloat(result.EquityOrDeposit) || null,
            monthly_payment: parseFloat(result.MonthlyPayment) || null,
            arrangement_fee: parseFloat(result.ArrangementFee) || null,
            arrangement_fee_perc_of_value: parseFloat(result.ArrangementFeePercOfValue) || null,
            loan_to_value_net: parseFloat(result.LoanToValueNet) || null,
            loan_to_value: parseFloat(result.LoanToValue) || null,
            property_value: parseFloat(result.PropertyValue) || null,
            interest_rate: parseFloat(result.InterestRate) || null,
            mortgage_term: parseInt(result.MortgageTerm) || null,
            repayment_type: result.RepaymentType || null,
            is_fixed_rate: result.IsFixedRate || null,
            fixed_rate_term: result.FixedRateTerm || null,
            gross_loan: result.GrossLoan != null && !isNaN(parseFloat(result.GrossLoan)) ? parseFloat(result.GrossLoan) : null,
            net_loan: parseFloat(result.NetLoan) || null,
            lender_name: result.LenderName || null,
            result_order: index
          };
          loanResults.push(loanResult);
        } catch (mapError) {
          console.error(`❌ Error mapping result at index ${index}:`, mapError);
          console.error(`❌ Result data:`, JSON.stringify(result).substring(0, 500));
        }
      }
      
      console.log(`📊 Mapped ${loanResults.length} valid loan results out of ${resultsArray.length} total results`);
      console.log(`📊 Result orders in mapped array:`, loanResults.map(r => r.result_order).join(', '));

      console.log(`📊 Attempting to insert ${loanResults.length} loan results into database...`);
      // Insert all results - Supabase .select() may have limits, so we'll verify by querying after insert
      const { data: insertedResults, error: resultsError } = await supabaseService
        .from('commercial_loan_results')
        .insert(loanResults)
        .select('id');

      if (resultsError) {
        console.error('❌ Error storing loan results:');
        console.error('❌ Error code:', resultsError.code);
        console.error('❌ Error message:', resultsError.message);
        console.error('❌ Error details:', resultsError.details);
        console.error('❌ Error hint:', resultsError.hint);
        console.error('❌ Full error:', JSON.stringify(resultsError, null, 2));
        console.error('❌ Attempted to insert:', loanResults.length, 'results');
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

      // Verify actual count by querying the database
      const { count: actualCount, error: countError } = await supabaseService
        .from('commercial_loan_results')
        .select('*', { count: 'exact', head: true })
        .eq('search_id', searchId);

      const insertedCount = countError ? (insertedResults ? insertedResults.length : loanResults.length) : (actualCount || 0);
      console.log(`✅ Successfully stored ${insertedCount} loan results`);
      console.log(`✅ Inserted results count (from select):`, insertedResults ? insertedResults.length : 0);
      console.log(`✅ Actual count in database:`, actualCount || 0);
      console.log(`✅ Expected results count:`, loanResults.length);
      
      if (insertedCount !== loanResults.length) {
        console.warn(`⚠️ Mismatch: Expected ${loanResults.length} results but ${insertedCount} were stored`);
      }

      console.log(`✅ Stored ${resultsCount} loan results for search ${searchId}`);
    }

    return {
      success: true,
      error: null,
      searchId: searchId,
      resultsCount: resultsCount
    };

  } catch (error: any) {
    console.error('❌ Error in storeCommercialLoanResults:', error);
    return {
      success: false,
      error: error,
      searchId: null,
      resultsCount: 0
    };
  }
}

