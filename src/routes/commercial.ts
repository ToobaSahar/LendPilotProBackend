import express, { Request, Response } from 'express';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { storeCommercialLoanResults } from '../utils/storeCommercialLoanResults';
import { calculateLeadStatus } from '../utils/calculateLeadStatus';
import { sendToGHL } from '../utils/sendToGHL';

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
 * POST /api/commercial
 * Search for commercial finance options via Brickflow API
 */
router.post('/', async (req: Request, res: Response) => {
  try {
    // Extract form fields
    const {
      ExternalRequestRef,
      ExternalSearchRef,
      PropertyLocation,
      CurrentValue,
      OwnOrPurchase,
      OriginalPurchaseDate,
      CurrentPropertyType,
      BorrowingEntityType,
      GrossMonthlyRentalIncome,
      PurchaseCosts,
      PurchasePrice,
      MortgageInterestType,
      LoanRepaymentType,
      FixedRateTerm,
      LoanCompletionType,
      TimeLeftOnLease,
      MortgageTerm,
      NetLoanRequired,
      MaxLoanRequired,
      // Additional fields for storage
      FirstName,
      LastName,
      Email,
      Contact,
      ProjectName,
      HasPropertyDeal,            // string - new project readiness field
      TargetTimeframe,            // string - new project readiness field
      LenderOrBorrower,           // string - works funded by borrower or lender
      PropertyViewed,             // string - 'yes' or 'no'
      AlreadyOwnProperty,         // string - 'yes' or 'no'
      PurchasePriceAgreed,        // string - 'yes' or 'no'
      OwnerOrInvestment,         // string - 'owner-occupied' or 'investment'
      LandOrProperty,             // string - Land or Property field
      LoanTerm = null,            // number/string - Loan Term in months (optional - removed from commercial form)
      GDV,                        // decimal - Gross Development Value
      SourcePage = 'home',        // string - source page identifier for GHL webhook routing
      UserId = null  // User ID from logged in user (optional, defaults to null)
    } = req.body;

    // Helper functions for type conversion
    const toDecimal = (value: any): number => {
      if (value === null || value === undefined || value === '') return 0;
      const cleaned = value.toString().replace(/,/g, '').replace(/£/g, '').trim();
      if (cleaned === '' || cleaned === '0') return 0;
      const parsed = parseFloat(cleaned);
      return isNaN(parsed) ? 0 : parsed;
    };

    const toInt = (value: any): number => {
      if (value === null || value === undefined || value === '') return 0;
      const cleaned = value.toString().replace(/,/g, '').trim();
      if (cleaned === '' || cleaned === '0') return 0;
      const parsed = parseInt(cleaned, 10);
      return isNaN(parsed) ? 0 : parsed;
    };

    const toBool = (value: any): boolean => {
      if (value === null || value === undefined) return false;
      if (typeof value === 'boolean') return value;
      if (typeof value === 'string') {
        const lower = value.toLowerCase().trim();
        return lower === 'true' || lower === 'yes' || lower === '1';
      }
      return Boolean(value);
    };

    const toString = (value: any): string | null => {
      if (value === null || value === undefined || value === '') return null;
      const trimmed = String(value).trim();
      return trimmed === '' ? null : trimmed;
    };

    // Normalize OwnOrPurchase - API expects "Own" or "purchasing" (capitalized)
    const normalizeOwnOrPurchase = (value: any): string => {
      if (!value) return 'Own';
      const normalized = String(value).trim();
      if (normalized.toLowerCase() === 'already-own' || normalized.toLowerCase() === 'own') return 'Own';
      if (normalized.toLowerCase() === 'purchase' || normalized.toLowerCase() === 'purchasing') return 'purchasing';
      if (normalized === 'Own' || normalized === 'purchasing') return normalized;
      return 'Own';
    };

    // Normalize LandOrProperty - API expects "Property" or "Land" (capitalized)
    const normalizeLandOrProperty = (value: any): string => {
      if (!value) return 'Property';
      const normalized = String(value).trim();
      if (normalized.toLowerCase() === 'property') return 'Property';
      if (normalized.toLowerCase() === 'land') return 'Land';
      return normalized; // Return as-is if already capitalized
    };

    // Get Bearer token from environment
    const bearerToken = process.env.BRICKFLOW_API_TOKEN;
    if (!bearerToken) {
      console.error('❌ BRICKFLOW_API_TOKEN not configured in .env file');
      return res.status(500).json({
        success: false,
        error: 'Brickflow API token not configured'
      });
    }

    // Build request body with proper type conversions
    const externalRequestRefValue = ExternalRequestRef ? String(ExternalRequestRef).trim() : '';
    const externalSearchRefValue = ExternalSearchRef ? String(ExternalSearchRef).trim() : '';

    // Handle OriginalPurchaseDate - Brickflow requires a date even when purchasing
    const normalizedOwnOrPurchase = normalizeOwnOrPurchase(OwnOrPurchase);
    let finalOriginalPurchaseDate = toString(OriginalPurchaseDate);
    
    // If purchasing and date is null, use current date (Brickflow API requirement)
    if (normalizedOwnOrPurchase === 'purchasing' && !finalOriginalPurchaseDate) {
      finalOriginalPurchaseDate = new Date().toISOString();
    }

    // Debug logging for numeric fields to verify values received from frontend
    console.log('🔍 Numeric field values received from frontend:', {
      CurrentValue: CurrentValue,
      GrossMonthlyRentalIncome: GrossMonthlyRentalIncome,
      PurchaseCosts: PurchaseCosts,
      PurchasePrice: PurchasePrice,
      NetLoanRequired: NetLoanRequired,
      MaxLoanRequired: MaxLoanRequired
    });

    const brickflowRequestBody = {
      ExternalRequestRef: externalRequestRefValue,
      ExternalSearchRef: externalSearchRefValue,
      PropertyLocation: toString(PropertyLocation) || 'London',
      CurrentValue: toDecimal(CurrentValue),
      OwnOrPurchase: normalizedOwnOrPurchase,
      CurrentPropertyType: toString(CurrentPropertyType) || 'Office',
      BorrowingEntityType: toString(BorrowingEntityType) || 'Company',
      GrossMonthlyRentalIncome: toDecimal(GrossMonthlyRentalIncome),
      PurchaseCosts: toDecimal(PurchaseCosts),
      ...(normalizedOwnOrPurchase === 'purchasing' && PurchasePrice !== undefined && PurchasePrice !== null && { PurchasePrice: toDecimal(PurchasePrice) }),
      MortgageInterestType: toString(MortgageInterestType) || 'Fixed',
      LandOrProperty: normalizeLandOrProperty(LandOrProperty) || 'Property',
      LoanTerm: (LoanTerm != null && LoanTerm !== '') ? toInt(LoanTerm) : 0,
      LoanRepaymentType: toString(LoanRepaymentType) || 'InterestOnly',
      FixedRateTerm: toString(FixedRateTerm) || 'FiveYear',
      LoanCompletionType: toString(LoanCompletionType) || 'AsSoonAsPossible',
      TimeLeftOnLease: toString(TimeLeftOnLease) || 'MoreThanThreeYears',
      MortgageTerm: toInt(MortgageTerm),
      ...(!toBool(MaxLoanRequired) && { NetLoanRequired: toDecimal(NetLoanRequired ?? 0) }),
      MaxLoanRequired: toBool(MaxLoanRequired),
      OwnerOrInvestment: toString(OwnerOrInvestment) || 'investment'
    };

    console.log('📤 Calling Brickflow Commercial API with data:', JSON.stringify(brickflowRequestBody, null, 2));

    // Call Brickflow API
    const requestHeaders = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${bearerToken}`
    };

    const brickflowResponse = await fetch('https://app.brickflow.com/api/external/v1/commercial', {
      method: 'PUT',
      headers: requestHeaders,
      body: JSON.stringify(brickflowRequestBody)
    });

    // Get response text first
    const responseText = await brickflowResponse.text();
    console.log('📋 Raw Brickflow API Response Text length:', responseText.length);
    console.log('📋 Raw Brickflow API Response Text (first 500 chars):', responseText.substring(0, 500));
    console.log('📋 Raw Brickflow API Response Text (last 500 chars):', responseText.substring(Math.max(0, responseText.length - 500)));

    if (!brickflowResponse.ok) {
      console.error('❌ Brickflow API error:', {
        status: brickflowResponse.status,
        statusText: brickflowResponse.statusText,
        error: responseText
      });
      return res.status(brickflowResponse.status).json({
        success: false,
        error: `Brickflow API error: ${brickflowResponse.statusText}`,
        details: responseText
      });
    }

    // Parse JSON response
    let brickflowData;
    try {
      brickflowData = JSON.parse(responseText);
    } catch (parseError: any) {
      console.error('❌ Failed to parse Brickflow API response as JSON:', parseError);
      console.error('❌ Parse error at position:', parseError.message);
      return res.status(500).json({
        success: false,
        error: 'Invalid JSON response from Brickflow API',
        details: responseText
      });
    }

    console.log('✅ Brickflow API response received:', {
      hasResults: !!brickflowData.Results,
      resultsCount: brickflowData.Results?.length || 0,
      responseInfo: brickflowData.ResponseInfo,
      hasResultID: !!brickflowData.ResultID,
      hasCallBackURL: !!brickflowData.CallBackURL
    });
    
    // Log the FULL response for debugging
    console.log('📋 FULL Brickflow API Response:', JSON.stringify(brickflowData, null, 2));

    // Check if response indicates async processing (has ResultID or CallBackURL but no Results)
    if (brickflowData.ResultID || brickflowData.CallBackURL) {
      console.warn('⚠️ API response indicates async processing. Results may be available later via callback or polling.');
    }

    // Check if Results array is missing
    if (!brickflowData.Results || !Array.isArray(brickflowData.Results)) {
      console.warn('⚠️ No Results array in response. This might indicate:', {
        responseInfo: brickflowData.ResponseInfo,
        possibleReasons: [
          'Invalid request parameters',
          'No matching loan options found',
          'Async processing (check ResultID or CallBackURL)',
          'API endpoint or method mismatch'
        ]
      });
    }

    // Return the response to frontend
    res.status(200).json({
      success: true,
      data: brickflowData
    });

    // =====================================================
    // Store form data in commercial_finance_applications table
    // AND store API response in commercial_loan_searches and commercial_loan_results tables
    // This runs AFTER response is sent - completely non-blocking and won't affect the API call
    // =====================================================
    // Store all needed variables locally to avoid closure issues
    const storageData = {
      supabaseService: supabaseService,
      authHeader: req.headers.authorization,
      externalRequestRefValue: externalRequestRefValue,
      externalSearchRefValue: externalSearchRefValue,
      PropertyLocation: PropertyLocation,
      CurrentValue: CurrentValue,
      OwnOrPurchase: OwnOrPurchase,
      OriginalPurchaseDate: OriginalPurchaseDate,
      CurrentPropertyType: CurrentPropertyType,
      BorrowingEntityType: BorrowingEntityType,
      GrossMonthlyRentalIncome: GrossMonthlyRentalIncome,
      PurchaseCosts: PurchaseCosts,
      PurchasePrice: PurchasePrice,
      MortgageInterestType: MortgageInterestType,
      LoanRepaymentType: LoanRepaymentType,
      FixedRateTerm: FixedRateTerm,
      LoanCompletionType: LoanCompletionType,
      TimeLeftOnLease: TimeLeftOnLease,
      MortgageTerm: MortgageTerm,
      NetLoanRequired: NetLoanRequired,
      MaxLoanRequired: MaxLoanRequired,
      // Additional fields for storage
      FirstName: FirstName,
      LastName: LastName,
      Email: Email,
      Contact: Contact,
      ProjectName: ProjectName,
      HasPropertyDeal: HasPropertyDeal,
      TargetTimeframe: TargetTimeframe,
      LenderOrBorrower: LenderOrBorrower,
      PropertyViewed: PropertyViewed,
      AlreadyOwnProperty: AlreadyOwnProperty,
      PurchasePriceAgreed: PurchasePriceAgreed,
      OwnerOrInvestment: OwnerOrInvestment,
      LandOrProperty: LandOrProperty,
      LoanTerm: LoanTerm,
      GDV: GDV,
      SourcePage: SourcePage,
      // User ID from logged in user
      UserId: UserId,
      // API response data for storage
      brickflowData: brickflowData
    };

    // Run storage completely asynchronously - won't block or interfere
    setImmediate(async () => {
      console.log('🚀 Starting data storage process for commercial finance...');
      try {
        if (!storageData.supabaseService) {
          console.error('❌ Supabase service client not configured - form data will not be stored');
          console.error('❌ Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env file');
          return;
        }

        console.log('✅ Supabase service client is configured');

        // Extract email from form data (no user_id needed - will be linked after signup)
        const userEmail = toString(storageData.Email);
        
        console.log('📧 Email extracted:', userEmail ? `"${userEmail}"` : 'MISSING');
        
        if (!userEmail || userEmail.trim() === '') {
          console.error('❌ No email provided - form data will not be stored');
          console.error('❌ Email value:', storageData.Email);
          return;
        }

        console.log('📧 Storing form data with email:', userEmail);

        // Get next search number for this user (per-user counter starting from 1)
        let searchNumber = 1;
        try {
          // Count existing records for this email and add 1
          const { count, error: countError } = await storageData.supabaseService
            .from('commercial_finance_applications')
            .select('*', { count: 'exact', head: true })
            .eq('email', userEmail);
          
          if (countError) {
            console.error('❌ Error counting existing searches for user:', countError);
          } else {
            searchNumber = (count || 0) + 1;
            console.log('✅ Generated search number for user:', searchNumber);
          }
        } catch (countException: any) {
          console.error('❌ Exception counting searches:', countException);
        }

        // Normalize OwnOrPurchase for database storage (table expects 'Own' or 'Purchasing')
        const normalizeOwnOrPurchaseForDB = (value: any): string => {
          if (!value) return 'Own';
          const normalized = String(value).trim();
          if (normalized === 'Own' || normalized.toLowerCase() === 'own' || normalized.toLowerCase() === 'already-own') return 'Own';
          if (normalized === 'Purchasing' || normalized.toLowerCase() === 'purchase' || normalized.toLowerCase() === 'purchasing') return 'Purchasing';
          return 'Own';
        };

        // Normalize has_property_deal to match database constraint
        // Constraint expects: 'Yes, I have a property / offer / project' or 'No, I''m still looking'
        // Note: In SQL, I''m means I'm (double single quote = escaped single quote)
        const normalizeHasPropertyDeal = (value: any): string | null => {
          if (!value) return null;
          const normalized = String(value).trim();
          // Match exact constraint values (with spaces around slashes)
          // Handle variations: with/without spaces around slashes
          if (normalized === 'Yes, I have a property / offer / project' || 
              normalized === 'Yes, I have a property/offer/project' ||
              normalized.toLowerCase().includes('yes, i have a property')) {
            return 'Yes, I have a property / offer / project';
          }
          // Handle variations: the constraint stores 'No, I''m still looking' (double single quote in SQL = single apostrophe in text)
          // When sending from JS, we send 'No, I\'m still looking' and PostgreSQL interprets it correctly
          const noLookingPattern = normalized.toLowerCase();
          if (normalized === 'No, I\'m still looking' || 
              normalized === "No, I'm still looking" ||
              (noLookingPattern.includes('no, i') && noLookingPattern.includes('still looking'))) {
            return 'No, I\'m still looking'; // JavaScript string with escaped apostrophe
          }
          return null;
        };

        // Normalize LandOrProperty for database storage (lowercase)
        const normalizeLandOrPropertyForDB = (value: any): string | null => {
          if (!value) return null;
          const normalized = String(value).trim().toLowerCase();
          if (normalized === 'property' || normalized === 'land') return normalized;
          return null;
        };

        // Normalize yes/no values for property readiness fields
        const normalizeYesNo = (value: any): string | null => {
          if (!value) return null;
          const normalized = String(value).trim().toLowerCase();
          if (normalized === 'yes' || normalized === 'true' || normalized === '1') return 'yes';
          if (normalized === 'no' || normalized === 'false' || normalized === '0') return 'no';
          return null;
        };

        // Normalize LoanRepaymentType for Supabase - convert "Capital&Interest" to "CapitalAndInterest"
        const normalizeLoanRepaymentTypeForSupabase = (value: any): string | null => {
          if (!value) return null;
          const normalized = String(value).trim();
          // Convert "Capital&Interest" to "CapitalAndInterest" for Supabase constraint
          if (normalized === 'Capital&Interest') return 'CapitalAndInterest';
          return normalized;
        };

        // Calculate lead status before creating formData object
        // Use normalized values to ensure correct matching (when Max. loan is yes, NetLoanRequired is not sent - use 0)
        const normalizedHasPropertyDeal = normalizeHasPropertyDeal(storageData.HasPropertyDeal);
        const normalizedTargetTimeframe = toString(storageData.TargetTimeframe);
        const normalizedNetLoanRequired = toBool(storageData.MaxLoanRequired) ? 0 : toDecimal(storageData.NetLoanRequired);
        
        // Debug logging to see what values are being used
        console.log('🔍 Lead status calculation inputs:', {
          HasPropertyDeal: storageData.HasPropertyDeal,
          normalizedHasPropertyDeal: normalizedHasPropertyDeal,
          TargetTimeframe: storageData.TargetTimeframe,
          normalizedTargetTimeframe: normalizedTargetTimeframe,
          NetLoanRequired: storageData.NetLoanRequired,
          normalizedNetLoanRequired: normalizedNetLoanRequired,
          MaxLoanRequired: storageData.MaxLoanRequired
        });
        
        const calculatedLeadStatus = calculateLeadStatus(
          normalizedHasPropertyDeal,
          normalizedTargetTimeframe,
          normalizedNetLoanRequired
        );
        
        console.log('🔍 Calculated lead_status:', calculatedLeadStatus);

        // Prepare form data for storage (using email, user_id will be set after signup)
        const formData: any = {
          // user_id from logged in user if provided, otherwise NULL (column is nullable)
          user_id: UserId || null,
          // Search number (per-user counter)
          search_number: searchNumber,
          // External references
          external_request_ref: storageData.externalRequestRefValue,
          external_search_ref: storageData.externalSearchRefValue,
          // Contact information
          first_name: toString(storageData.FirstName),
          last_name: toString(storageData.LastName),
          email: userEmail,
          contact_phone: toString(storageData.Contact),
          project_name: toString(storageData.ProjectName),
          // Property details
          property_location: toString(storageData.PropertyLocation),
          current_value: toDecimal(storageData.CurrentValue),
          own_or_purchase: normalizeOwnOrPurchaseForDB(storageData.OwnOrPurchase),
          original_purchase_date: storageData.OriginalPurchaseDate 
            ? new Date(storageData.OriginalPurchaseDate).toISOString() 
            : null,
          current_property_type: toString(storageData.CurrentPropertyType),
          // Borrowing entity
          borrowing_entity_type: toString(storageData.BorrowingEntityType),
          // Financial details
          gross_monthly_rental_income: toDecimal(storageData.GrossMonthlyRentalIncome),
          purchase_costs: toDecimal(storageData.PurchaseCosts),
          purchase_price: storageData.PurchasePrice ? toDecimal(storageData.PurchasePrice) : null,
          // Mortgage details
          mortgage_interest_type: toString(storageData.MortgageInterestType),
          loan_repayment_type: normalizeLoanRepaymentTypeForSupabase(storageData.LoanRepaymentType),
          fixed_rate_term: toString(storageData.FixedRateTerm),
          loan_completion_type: toString(storageData.LoanCompletionType),
          time_left_on_lease: toString(storageData.TimeLeftOnLease),
          mortgage_term: toInt(storageData.MortgageTerm),
          net_loan_required: toBool(storageData.MaxLoanRequired) ? null : toDecimal(storageData.NetLoanRequired),
          max_loan_available: toBool(storageData.MaxLoanRequired),
          // New project readiness fields
          has_property_deal: normalizeHasPropertyDeal(storageData.HasPropertyDeal),
          target_timeframe: toString(storageData.TargetTimeframe),
          lender_or_borrower: toString(storageData.LenderOrBorrower),
          // Property readiness fields
          property_viewed: normalizeYesNo(storageData.PropertyViewed),
          already_own_property: normalizeYesNo(storageData.AlreadyOwnProperty),
          purchase_price_agreed: normalizeYesNo(storageData.PurchasePriceAgreed),
          owner_or_investment: toString(storageData.OwnerOrInvestment),
          // Land or Property and Loan Term fields
          land_or_property: normalizeLandOrPropertyForDB(storageData.LandOrProperty),
          loan_term: (storageData.LoanTerm !== null && storageData.LoanTerm !== undefined && storageData.LoanTerm !== '') 
            ? toInt(storageData.LoanTerm) 
            : null,
          // Lead status (calculated based on conditions)
          lead_status: calculatedLeadStatus
        };

        // Log form data before storing (for debugging)
        console.log('📦 Form data to store:', JSON.stringify(formData, null, 2));
        console.log('📦 Lead status in formData:', formData.lead_status);
        console.log('📦 HasPropertyDeal from storageData:', storageData.HasPropertyDeal);
        console.log('📦 TargetTimeframe from storageData:', storageData.TargetTimeframe);
        console.log('📦 NetLoanRequired from storageData:', storageData.NetLoanRequired);
        console.log('📦 Lead status type:', typeof formData.lead_status);
        console.log('📦 Lead status value:', formData.lead_status);
        console.log('📦 Attempting to insert into commercial_finance_applications table...');

        // Store in commercial_finance_applications table (including property_viewed, already_own_property, and purchase_price_agreed)
        // Explicitly select lead_status to verify it was saved
        const { data: storedRecord, error: storeError } = await storageData.supabaseService
          .from('commercial_finance_applications')
          .insert(formData)
          .select('*, lead_status')
          .single();

        if (storeError) {
          console.error('❌ Error storing commercial finance application:');
          console.error('❌ Error code:', storeError.code);
          console.error('❌ Error message:', storeError.message);
          console.error('❌ Error details:', storeError.details);
          console.error('❌ Error hint:', storeError.hint);
          console.error('❌ Full error object:', JSON.stringify(storeError, null, 2));
          console.error('❌ This might be because:');
          console.error('   1. Migration script not run (user_id is still NOT NULL)');
          console.error('   2. Table structure mismatch');
          console.error('   3. Missing required columns');
        } else {
          console.log('✅ Successfully stored commercial finance application');
          console.log('✅ Stored record ID:', storedRecord?.id);
          console.log('✅ Lead status in stored record:', storedRecord?.lead_status);
          
          // Update user's phone in users table if user_id exists and phone is provided
          if (storageData.UserId && storageData.Contact) {
            try {
              console.log('📞 Updating user phone in users table...');
              const { error: userPhoneUpdateError } = await storageData.supabaseService
                .from('users')
                .update({ phone: toString(storageData.Contact) })
                .eq('id', storageData.UserId);
              
              if (userPhoneUpdateError) {
                console.error('❌ Error updating user phone:', userPhoneUpdateError);
              } else {
                console.log('✅ Successfully updated user phone in users table');
              }
            } catch (phoneUpdateException) {
              console.error('❌ Exception updating user phone:', phoneUpdateException);
            }
          }
          
          // Send data to GHL webhook
          const ghlWebhookUrl = 'https://services.leadconnectorhq.com/hooks/DMvsS7oDcIR5MdEUhoGY/webhook-trigger/d978296e-779c-42a7-908b-25b98cf25202';
          try {
            // Prepare payload with all form data plus id and lead_status from Supabase
            // Use stored record's lead_status, fallback to formData's lead_status
            // Override loan_repayment_type with original value (Capital&Interest) for GHL
            const ghlPayload = {
              ...formData,
              id: storedRecord.id,
              lead_status: storedRecord.lead_status || formData.lead_status,
              loan_repayment_type: toString(storageData.LoanRepaymentType) // Use original value for GHL
            };
            
            console.log('📤 Lead status in GHL payload:', ghlPayload.lead_status);
            console.log('📤 GHL Payload being sent:', JSON.stringify(ghlPayload, null, 2));
            
            const ghlResult = await sendToGHL(ghlWebhookUrl, ghlPayload);
            if (ghlResult.success) {
              console.log('✅ Successfully sent data to GHL webhook');
            } else {
              console.error('❌ Error sending to GHL webhook:', ghlResult.error);
              // Don't throw - continue with other operations even if GHL fails
            }
          } catch (ghlError: any) {
            console.error('❌ Exception sending to GHL webhook:', ghlError);
            // Don't throw - continue with other operations even if GHL fails
          }
          
          // Store API response in commercial_loan_searches and commercial_loan_results tables
          if (storageData.brickflowData) {
            console.log('📦 Starting to store API response (loan results)...');
            console.log('📦 Has brickflowData:', !!storageData.brickflowData);
            console.log('📦 Results count:', storageData.brickflowData?.Results?.length || 0);
            
            try {
              const storeResult = await storeCommercialLoanResults({
                supabaseService: storageData.supabaseService,
                userEmail: userEmail,
                userId: UserId || null,
                externalRequestRef: storageData.externalRequestRefValue,
                apiResponse: storageData.brickflowData,
                commercialFinanceId: storedRecord.id
              });

              if (storeResult.success) {
                console.log(`✅ Successfully stored API response`);
                console.log(`✅ Stored ${storeResult.resultsCount} loan results`);
                console.log(`✅ Search ID: ${storeResult.searchId}`);
              } else {
                console.error('❌ Error storing API response:');
                console.error('❌ Error:', storeResult.error);
                console.error('❌ This might be because:');
                console.error('   1. Migration script not run (user_id is still NOT NULL or email column missing)');
                console.error('   2. Table structure mismatch');
                console.error('   3. Missing required columns in loan tables');
              }
            } catch (apiStorageError: any) {
              console.error('❌ Exception while storing API response:');
              console.error('❌ Error:', apiStorageError);
              console.error('❌ Stack:', apiStorageError.stack);
            }
          } else {
            console.warn('⚠️ No brickflowData to store - API response was empty');
          }
        }
        console.log('✅ Data storage process completed');
      } catch (storageError: any) {
        console.error('❌ Fatal error during form data storage:');
        console.error('❌ Error message:', storageError.message);
        console.error('❌ Error stack:', storageError.stack);
        console.error('❌ Full error:', JSON.stringify(storageError, Object.getOwnPropertyNames(storageError), 2));
      }
    });

  } catch (error: any) {
    console.error('❌ Error in commercial route:', error);
    
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        error: error.message || 'Internal server error',
        message: error.message || 'Internal Server Error'
      });
    }
  }
});

export default router;



