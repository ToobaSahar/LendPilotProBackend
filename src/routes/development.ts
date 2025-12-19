import express, { Request, Response } from 'express';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { storeDevelopmentLoanResults } from '../utils/storeDevelopmentLoanResults';
import { calculateLeadStatus } from '../utils/calculateLeadStatus';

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
 * POST /api/development/search
 * Search for development finance options via Brickflow API
 */
router.post('/search', async (req: Request, res: Response) => {
  try {
    // Extract form fields - these should match the frontend field names
    const {
      ExternalRequestRef,       // string - required by API for tracking
      ExternalSearchRef,        // string - required by API for tracking
      PurchasePrice,           // decimal - from "Purchase Price"
      PurchaseCosts,            // decimal - from "Purchase Costs"
      OwnOrPurchase,            // string - from "Own or Purchase"
      LandCosts,                // decimal - from "Land Costs"
      BuildCost,                 // decimal - from "Build Cost"
      GDV,                      // decimal - from "GDV"
      BuildTerm,                 // int - from "Build Term (months)"
      AdditionalOngoingCosts,    // decimal - from "Additional Ongoing Costs"
      LoanTerm,                  // int - from "Loan Term (months)"
      MaxLoanRequired,           // bool - from "Max. loan"
      NetLoanRequired,           // decimal - from "Net Loan Required"
      PropertyLocation,          // string - needed for API
      PropertyClass,             // string - needed for API
      // Additional fields for storage
      FirstName,                // string - contact info
      LastName,                  // string - contact info
      Email,                    // string - contact info
      Contact,                   // string - contact phone
      ProjectName,               // string - project name
      PropertyAddress,           // string - property address
      ContingencyPercentage,     // decimal - contingency percentage
      CalculatedContingencyValue, // decimal - calculated contingency value
      TotalBuildCost,            // decimal - total build cost
      ProfessionalCostsFees,      // decimal - professional costs and fees
      PropertyViewed,            // string - 'yes' or 'no'
      AlreadyOwnProperty,         // string - 'yes' or 'no'
      PurchasePriceAgreed,        // string - 'yes' or 'no'
      ContingencyIncluded,        // boolean - contingency included flag
      HasPropertyDeal,            // string - new project readiness field
      TargetTimeframe,            // string - new project readiness field
      UserId = null              // string - user_id from logged in user (optional, defaults to null)
    } = req.body;

    // Validate required fields - check for actual values, not just truthy
    const validateNumeric = (value: any, fieldName: string) => {
      if (!value || value === '0' || value === '') {
        return { valid: false, error: `${fieldName} is required and must be greater than 0` };
      }
      const num = parseFloat(value.toString().replace(/,/g, ''));
      if (isNaN(num) || num <= 0) {
        return { valid: false, error: `${fieldName} must be a valid number greater than 0` };
      }
      return { valid: true };
    };

    const validateInteger = (value: any, fieldName: string) => {
      if (!value || value === '0' || value === '') {
        return { valid: false, error: `${fieldName} is required and must be greater than 0` };
      }
      const num = parseInt(value.toString().replace(/,/g, ''));
      if (isNaN(num) || num <= 0) {
        return { valid: false, error: `${fieldName} must be a valid integer greater than 0` };
      }
      return { valid: true };
    };

    // Validate all required fields with proper types
    const validations = [
      validateNumeric(PurchasePrice, 'PurchasePrice'),
      validateNumeric(LandCosts, 'LandCosts'),
      validateNumeric(BuildCost, 'BuildCost'),
      validateNumeric(PurchaseCosts, 'PurchaseCosts'),
      validateNumeric(GDV, 'GDV'),
      validateInteger(BuildTerm, 'BuildTerm'),
      validateInteger(LoanTerm, 'LoanTerm')
    ];

    const validationError = validations.find(v => !v.valid);
    if (validationError) {
      return res.status(400).json({
        success: false,
        error: validationError.error
      });
    }

    // Validate string fields
    if (!PropertyLocation || !PropertyClass || !OwnOrPurchase) {
      return res.status(400).json({
        success: false,
        error: 'PropertyLocation, PropertyClass, and OwnOrPurchase are required string fields'
      });
    }

    // Get Bearer token from environment
    const bearerToken = process.env.BRICKFLOW_API_TOKEN;
    if (!bearerToken) {
      console.error('❌ BRICKFLOW_API_TOKEN not configured in .env file');
      return res.status(500).json({
        success: false,
        error: 'Brickflow API token not configured'
      });
    }

    // Prepare request body for Brickflow API with exact field names and types
    // Helper functions for type conversion
    const toDecimal = (value: any): number => {
      if (value === null || value === undefined || value === '') return 0;
      const cleaned = value.toString().replace(/,/g, '').trim();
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

    // Normalize OwnOrPurchase to ensure it's exactly "Own" or "Purchasing"
    const normalizeOwnOrPurchase = (value: any): string => {
      if (!value) return 'Own'; // Default to "Own"
      const normalized = String(value).trim();
      // Handle legacy lowercase values
      if (normalized.toLowerCase() === 'own') return 'Own';
      if (normalized.toLowerCase() === 'purchase' || normalized.toLowerCase() === 'purchasing') return 'Purchasing';
      // If already correct, return as-is
      if (normalized === 'Own' || normalized === 'Purchasing') return normalized;
      // Default fallback
      return 'Own';
    };

    const normalizeYesNo = (value: any): string | null => {
      if (!value) return null;
      const normalized = String(value).trim().toLowerCase();
      if (normalized === 'yes' || normalized === 'true' || normalized === '1') return 'yes';
      if (normalized === 'no' || normalized === 'false' || normalized === '0') return 'no';
      return null;
    };

    // Build request body with ALL required fields including ExternalRequestRef and ExternalSearchRef
    // IMPORTANT: Field order matches Postman request exactly - some APIs are sensitive to field order
    // Ensure ExternalRequestRef and ExternalSearchRef are non-empty strings
    const externalRequestRefValue = ExternalRequestRef ? String(ExternalRequestRef).trim() : '';
    const externalSearchRefValue = ExternalSearchRef ? String(ExternalSearchRef).trim() : '';
    
    // Validate that ExternalRequestRef and ExternalSearchRef are not empty (API requirement)
    if (!externalRequestRefValue || !externalSearchRefValue) {
      console.warn('⚠️ ExternalRequestRef or ExternalSearchRef is empty - API may reject request');
    }
    
    const brickflowRequestBody = {
      ExternalRequestRef: externalRequestRefValue,        // string - REQUIRED by API (non-empty)
      ExternalSearchRef: externalSearchRefValue,         // string - REQUIRED by API (non-empty)
      PurchasePrice: toDecimal(PurchasePrice),                   // decimal
      LandCosts: toDecimal(LandCosts),                            // decimal
      BuildCost: toDecimal(BuildCost),                            // decimal
      PurchaseCosts: toDecimal(PurchaseCosts),                   // decimal
      PropertyLocation: toString(PropertyLocation),               // string (required by API)
      PropertyClass: toString(PropertyClass),                     // string (required by API)
      AdditionalOngoingCosts: toDecimal(AdditionalOngoingCosts), // decimal
      GDV: toDecimal(GDV),                                        // decimal
      BuildTerm: toInt(BuildTerm),                               // int
      OwnOrPurchase: normalizeOwnOrPurchase(OwnOrPurchase),      // string - must be "Own" or "Purchasing"
      LoanTerm: toInt(LoanTerm),                                  // int
      MaxLoanRequired: toBool(MaxLoanRequired),                   // bool
      NetLoanRequired: toDecimal(NetLoanRequired)                // decimal
    };

    // Log the exact request body that will be sent
    const requestBodyString = JSON.stringify(brickflowRequestBody);
    console.log('📤 Calling Brickflow API with data:', JSON.stringify(brickflowRequestBody, null, 2));
    console.log('📤 Request body string (exact):', requestBodyString);
    console.log('📤 Request details:', {
      method: 'PUT',
      url: 'https://app.brickflow.com/api/external/v1/development',
      hasBearerToken: !!bearerToken,
      bearerTokenLength: bearerToken ? bearerToken.length : 0,
      bearerTokenPreview: bearerToken ? bearerToken.substring(0, 20) + '...' : 'missing'
    });

    // Call Brickflow API
    const requestHeaders = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${bearerToken}`
    };
    
    console.log('📤 Request headers:', {
      'Content-Type': requestHeaders['Content-Type'],
      'Authorization': requestHeaders['Authorization'].substring(0, 30) + '...'
    });

    const brickflowResponse = await fetch('https://app.brickflow.com/api/external/v1/development', {
      method: 'PUT',
      headers: requestHeaders,
      body: requestBodyString
    });

    // Log response status and headers for debugging
    console.log('📡 Brickflow API Response Status:', {
      status: brickflowResponse.status,
      statusText: brickflowResponse.statusText,
      ok: brickflowResponse.ok,
      headers: Object.fromEntries(brickflowResponse.headers.entries())
    });

    // Get response text first to see what we're dealing with
    const responseText = await brickflowResponse.text();
    console.log('📋 Raw Brickflow API Response Text:', responseText);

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
    // Store form data in development_finance_applications table
    // AND store API response in development_loan_searches and development_loan_results tables
    // This runs AFTER response is sent - completely non-blocking and won't affect the API call
    // =====================================================
    // Store all needed variables locally to avoid closure issues
    const storageData = {
      supabaseService: supabaseService,
      authHeader: req.headers.authorization,
      externalRequestRefValue: externalRequestRefValue,
      externalSearchRefValue: externalSearchRefValue,
      PurchasePrice: PurchasePrice,
      LandCosts: LandCosts,
      BuildCost: BuildCost,
      PurchaseCosts: PurchaseCosts,
      PropertyLocation: PropertyLocation,
      PropertyClass: PropertyClass,
      AdditionalOngoingCosts: AdditionalOngoingCosts,
      GDV: GDV,
      BuildTerm: BuildTerm,
      OwnOrPurchase: OwnOrPurchase,
      LoanTerm: LoanTerm,
      MaxLoanRequired: MaxLoanRequired,
      NetLoanRequired: NetLoanRequired,
      // Additional fields
      FirstName: FirstName,
      LastName: LastName,
      Email: Email,
      Contact: Contact,
      ProjectName: ProjectName,
      PropertyAddress: PropertyAddress,
      ContingencyPercentage: ContingencyPercentage,
      CalculatedContingencyValue: CalculatedContingencyValue,
      TotalBuildCost: TotalBuildCost,
      ProfessionalCostsFees: ProfessionalCostsFees,
      PropertyViewed: PropertyViewed,
      AlreadyOwnProperty: AlreadyOwnProperty,
      PurchasePriceAgreed: PurchasePriceAgreed,
      ContingencyIncluded: ContingencyIncluded,
      HasPropertyDeal: HasPropertyDeal,
      TargetTimeframe: TargetTimeframe,
      // API response data for storage
      brickflowData: brickflowData
    };

    // Run storage completely asynchronously - won't block or interfere
    setImmediate(async () => {
      console.log('🚀 Starting data storage process...');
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
            .from('development_finance_applications')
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

        // Prepare form data for storage (using email, user_id will be set after signup)
        const formData = {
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
          property_class: toString(storageData.PropertyClass),
          property_address: toString(storageData.PropertyAddress),
          own_or_purchase: normalizeOwnOrPurchase(storageData.OwnOrPurchase),
          // Financial details
          purchase_price: toDecimal(storageData.PurchasePrice),
          land_costs: toDecimal(storageData.LandCosts),
          build_cost: toDecimal(storageData.BuildCost),
          purchase_costs: toDecimal(storageData.PurchaseCosts),
          additional_ongoing_costs: toDecimal(storageData.AdditionalOngoingCosts),
          gdv: toDecimal(storageData.GDV),
          contingency_included: toBool(storageData.ContingencyIncluded),
          contingency_percentage: toDecimal(storageData.ContingencyPercentage),
          calculated_contingency_value: toDecimal(storageData.CalculatedContingencyValue),
          total_build_cost: toDecimal(storageData.TotalBuildCost),
          professional_costs_fees: toDecimal(storageData.ProfessionalCostsFees),
          // Build details
          build_term: toInt(storageData.BuildTerm),
          // Loan requirements
          loan_term: toInt(storageData.LoanTerm),
          max_loan_required: toBool(storageData.MaxLoanRequired),
          net_loan_required: toDecimal(storageData.NetLoanRequired),
          // Project readiness
          property_viewed: normalizeYesNo(storageData.PropertyViewed),
          already_own_property: normalizeYesNo(storageData.AlreadyOwnProperty),
          purchase_price_agreed: normalizeYesNo(storageData.PurchasePriceAgreed),
          has_property_deal: toString(storageData.HasPropertyDeal),
          target_timeframe: toString(storageData.TargetTimeframe),
          // Lead status (calculated based on conditions)
          lead_status: calculateLeadStatus(
            storageData.HasPropertyDeal,
            storageData.TargetTimeframe,
            storageData.NetLoanRequired
          )
        };

          // Log form data before storing (for debugging)
          console.log('📦 Form data to store:', JSON.stringify(formData, null, 2));
          console.log('📦 Attempting to insert into development_finance_applications table...');

          // Store in development_finance_applications table first to get the unique ID
          const { data: storedRecord, error: storeError } = await storageData.supabaseService
            .from('development_finance_applications')
            .insert(formData)
            .select()
            .single();

          if (storeError) {
            console.error('❌ Error storing development finance application:');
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
            console.log('✅ Successfully stored development finance application');
            console.log('✅ Stored record ID:', storedRecord?.id);

            // Send form data to GHL webhook with the unique ID included
            try {
              console.log('📤 Sending form data to GHL webhook...');
              const ghlWebhookUrl = 'https://services.leadconnectorhq.com/hooks/DMvsS7oDcIR5MdEUhoGY/webhook-trigger/3c38edd6-67f0-4021-901a-fcad8e9f807f';
              
              // Include the unique ID in the payload along with all existing formData
              const ghlPayload = {
                ...formData,
                id: storedRecord?.id || null
              };
              
              const ghlResponse = await fetch(ghlWebhookUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify(ghlPayload)
              });

              if (ghlResponse.ok) {
                console.log('✅ Successfully sent data to GHL webhook');
                const responseText = await ghlResponse.text();
                console.log('📥 GHL webhook response:', responseText);
              } else {
                const errorText = await ghlResponse.text();
                console.error('❌ GHL webhook error:', {
                  status: ghlResponse.status,
                  statusText: ghlResponse.statusText,
                  error: errorText
                });
              }
            } catch (ghlError: any) {
              console.error('❌ Exception while sending data to GHL webhook:');
              console.error('❌ Error:', ghlError);
              console.error('❌ Stack:', ghlError.stack);
              // Don't throw - we don't want webhook errors to affect the main flow
            }
            
            // Store API response in development_loan_searches and development_loan_results tables
            if (storageData.brickflowData) {
              console.log('📦 Starting to store API response (loan results)...');
              console.log('📦 Has brickflowData:', !!storageData.brickflowData);
              console.log('📦 Results count:', storageData.brickflowData?.Results?.length || 0);
              
              try {
                const storeResult = await storeDevelopmentLoanResults({
                  supabaseService: storageData.supabaseService,
                  userEmail: userEmail,
                  userId: UserId || null,
                  externalRequestRef: storageData.externalRequestRefValue,
                  apiResponse: storageData.brickflowData,
                  developmentFinanceId: storedRecord.id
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
    console.error('❌ Error in development search route:', error);
    console.error('❌ Error name:', error.name);
    console.error('❌ Error message:', error.message);
    console.error('❌ Error stack:', error.stack);
    
    // Only send response if it hasn't been sent yet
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

