import express, { Request, Response } from 'express';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { storeBridgingLoanResults } from '../utils/storeBridgingLoanResults';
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
 * POST /api/bridging/pre-construction
 * Search for bridging finance pre-construction options via Brickflow API
 */
router.post('/pre-construction', async (req: Request, res: Response) => {
  try {
    // Extract form fields
    const {
      ExternalRequestRef,
      ExternalSearchRef,
      PropertyLocation,
      PurchasePrice,
      PurchaseCosts,
      EstimatedEndValueOfProperty,
      EstimatedSpending,
      CurrentValue,
      OwnOrPurchase,
      OriginalPurchaseDate,
      LandTotalOtherCosts,
      LandOrProperty,
      PlanningPermissionType,
      PropertyClass,
      LoanTerm,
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

    // Normalize OwnOrPurchase - API expects "Own" or "Purchasing"
    const normalizeOwnOrPurchase = (value: any): string => {
      if (!value) return 'Own';
      const normalized = String(value).trim();
      if (normalized.toLowerCase() === 'already-own' || normalized.toLowerCase() === 'own') return 'Own';
      if (normalized.toLowerCase() === 'purchase' || normalized.toLowerCase() === 'purchasing') return 'Purchasing';
      if (normalized === 'Own' || normalized === 'Purchasing') return normalized;
      return 'Own';
    };

    // Normalize PropertyLocation - API expects capitalized format like "London", "North West", etc.
    const normalizePropertyLocation = (value: any): string => {
      if (!value) return 'London';
      const locationMap: { [key: string]: string } = {
        'london': 'London',
        'north-west': 'North West',
        'midlands': 'Midlands',
        'east-anglia': 'East Anglia',
        'south-east': 'South East',
        'south-west': 'South West',
        'north-east': 'North East',
        'wales': 'Wales',
        'scotland': 'Scotland',
        'northern-ireland': 'Northern Ireland'
      };
      const normalized = String(value).trim().toLowerCase();
      return locationMap[normalized] || value;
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

    const brickflowRequestBody = {
      ExternalRequestRef: externalRequestRefValue,
      ExternalSearchRef: externalSearchRefValue,
      PropertyLocation: normalizePropertyLocation(PropertyLocation),
      PurchasePrice: toDecimal(PurchasePrice),
      PurchaseCosts: toDecimal(PurchaseCosts),
      EstimatedEndValueOfProperty: toDecimal(EstimatedEndValueOfProperty),
      EstimatedSpending: toDecimal(EstimatedSpending),
      CurrentValue: toDecimal(CurrentValue),
      OwnOrPurchase: normalizeOwnOrPurchase(OwnOrPurchase),
      OriginalPurchaseDate: toString(OriginalPurchaseDate), // ISO 8601 string
      LandTotalOtherCosts: toDecimal(LandTotalOtherCosts),
      LandOrProperty: normalizeLandOrProperty(LandOrProperty),
      PlanningPermissionType: toString(PlanningPermissionType),
      PropertyClass: toString(PropertyClass),
      LoanTerm: toInt(LoanTerm),
      NetLoanRequired: toDecimal(NetLoanRequired),
      MaxLoanRequired: toBool(MaxLoanRequired)
    };

    console.log('📤 Calling Brickflow Bridging Pre-construction API with data:', JSON.stringify(brickflowRequestBody, null, 2));

    // Call Brickflow API
    const requestHeaders = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${bearerToken}`
    };

    const brickflowResponse = await fetch('https://loansourcedemo2.ccqltd.com/api/external/v1/bridgingPreconstruction', {
      method: 'PUT',
      headers: requestHeaders,
      body: JSON.stringify(brickflowRequestBody)
    });

    // Get response text first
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
      responseInfo: brickflowData.ResponseInfo
    });

    // Return the response to frontend
    res.status(200).json({
      success: true,
      data: brickflowData
    });

    // =====================================================
    // Store form data in bridging_finance_applications table
    // AND store API response in bridging_loan_searches and bridging_loan_results tables
    // This runs AFTER response is sent - completely non-blocking and won't affect the API call
    // =====================================================
    // Store all needed variables locally to avoid closure issues
    const storageData = {
      supabaseService: supabaseService,
      authHeader: req.headers.authorization,
      externalRequestRefValue: externalRequestRefValue,
      externalSearchRefValue: externalSearchRefValue,
      PropertyLocation: PropertyLocation,
      PurchasePrice: PurchasePrice,
      PurchaseCosts: PurchaseCosts,
      EstimatedEndValueOfProperty: EstimatedEndValueOfProperty,
      EstimatedSpending: EstimatedSpending,
      CurrentValue: CurrentValue,
      OwnOrPurchase: OwnOrPurchase,
      OriginalPurchaseDate: OriginalPurchaseDate,
      LandTotalOtherCosts: LandTotalOtherCosts,
      LandOrProperty: LandOrProperty,
      PlanningPermissionType: PlanningPermissionType,
      PropertyClass: PropertyClass,
      LoanTerm: LoanTerm,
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
      // API response data for storage
      brickflowData: brickflowData
    };

    // Run storage completely asynchronously - won't block or interfere
    setImmediate(async () => {
      console.log('🚀 Starting data storage process for bridging pre-construction...');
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
            .from('bridging_finance_applications')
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

        // Normalize OwnOrPurchase for database storage (table expects 'already-own' or 'purchase')
        const normalizeOwnOrPurchaseForDB = (value: any): string => {
          if (!value) return 'already-own';
          const normalized = String(value).trim().toLowerCase();
          if (normalized === 'own' || normalized === 'already-own') return 'already-own';
          if (normalized === 'purchase' || normalized === 'purchasing') return 'purchase';
          return 'already-own';
        };

        // Normalize LandOrProperty for database storage (table expects lowercase 'property' or 'land')
        const normalizeLandOrPropertyForDB = (value: any): string => {
          if (!value) return 'property';
          const normalized = String(value).trim().toLowerCase();
          if (normalized === 'property' || normalized === 'land') return normalized;
          return 'property';
        };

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
          // Use case
          use_case: 'pre-construction',
          // Property details
          property_location: toString(storageData.PropertyLocation),
          property_class: toString(storageData.PropertyClass),
          own_or_purchase: normalizeOwnOrPurchaseForDB(storageData.OwnOrPurchase),
          land_or_property: normalizeLandOrPropertyForDB(storageData.LandOrProperty),
          current_value: toDecimal(storageData.CurrentValue),
          purchase_price: toDecimal(storageData.PurchasePrice),
          purchase_costs: toDecimal(storageData.PurchaseCosts),
          // Additional fields for pre-construction use case
          estimated_end_value: toDecimal(storageData.EstimatedEndValueOfProperty),
          estimated_spending: toDecimal(storageData.EstimatedSpending),
          original_purchase_date: storageData.OriginalPurchaseDate
            ? new Date(storageData.OriginalPurchaseDate).toISOString() 
            : null,
          land_total_other_costs: toDecimal(storageData.LandTotalOtherCosts),
          planning_permission_type: toString(storageData.PlanningPermissionType),
          // Loan requirements
          loan_term: toInt(storageData.LoanTerm),
          max_loan_available: toBool(storageData.MaxLoanRequired),
          net_loan_required: toDecimal(storageData.NetLoanRequired),
          // New project readiness fields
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
        console.log('📦 Attempting to insert into bridging_finance_applications table...');

        // Store in bridging_finance_applications table
        const { data: storedRecord, error: storeError } = await storageData.supabaseService
          .from('bridging_finance_applications')
          .insert(formData)
          .select()
          .single();

        if (storeError) {
          console.error('❌ Error storing bridging finance application:');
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
          console.log('✅ Successfully stored bridging finance application');
          console.log('✅ Stored record ID:', storedRecord?.id);
          
          // Store API response in bridging_loan_searches and bridging_loan_results tables
          if (storageData.brickflowData) {
            console.log('📦 Starting to store API response (loan results)...');
            console.log('📦 Has brickflowData:', !!storageData.brickflowData);
            console.log('📦 Results count:', storageData.brickflowData?.Results?.length || 0);
            
            try {
              const storeResult = await storeBridgingLoanResults({
                supabaseService: storageData.supabaseService,
                userEmail: userEmail,
                userId: UserId || null,
                externalRequestRef: storageData.externalRequestRefValue,
                apiResponse: storageData.brickflowData,
                bridgingFinanceId: storedRecord.id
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
    console.error('❌ Error in bridging pre-construction route:', error);
    
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        error: error.message || 'Internal server error',
        message: error.message || 'Internal Server Error'
      });
    }
  }
});

/**
 * POST /api/bridging/purchase-refinance
 * Search for bridging finance purchase/refinance options via Brickflow API
 */
router.post('/purchase-refinance', async (req: Request, res: Response) => {
  try {
    // Extract form fields
    const {
      ExternalRequestRef,
      ExternalSearchRef,
      PropertyLocation,
      PurchasePrice,
      PurchaseCosts,
      EstimatedEndValueOfProperty,
      EstimatedSpending,
      CurrentValue,
      OwnOrPurchase,
      OriginalPurchaseDate,
      LandTotalOtherCosts,
      LandOrProperty,
      PropertyClass,
      LoanTerm,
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

    // Normalize OwnOrPurchase - API expects "Own" or "Purchasing"
    const normalizeOwnOrPurchase = (value: any): string => {
      if (!value) return 'Own';
      const normalized = String(value).trim();
      if (normalized.toLowerCase() === 'already-own' || normalized.toLowerCase() === 'own') return 'Own';
      if (normalized.toLowerCase() === 'purchase' || normalized.toLowerCase() === 'purchasing') return 'Purchasing';
      if (normalized === 'Own' || normalized === 'Purchasing') return normalized;
      return 'Own';
    };

    // Normalize PropertyLocation - API expects capitalized format like "London", "North West", etc.
    const normalizePropertyLocation = (value: any): string => {
      if (!value) return 'London';
      const locationMap: { [key: string]: string } = {
        'london': 'London',
        'north-west': 'North West',
        'midlands': 'Midlands',
        'east-anglia': 'East Anglia',
        'south-east': 'South East',
        'south-west': 'South West',
        'north-east': 'North East',
        'wales': 'Wales',
        'scotland': 'Scotland',
        'northern-ireland': 'Northern Ireland'
      };
      const normalized = String(value).trim().toLowerCase();
      return locationMap[normalized] || value;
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

    const brickflowRequestBody = {
      ExternalRequestRef: externalRequestRefValue,
      ExternalSearchRef: externalSearchRefValue,
      PropertyLocation: normalizePropertyLocation(PropertyLocation),
      PurchasePrice: toDecimal(PurchasePrice),
      PurchaseCosts: toDecimal(PurchaseCosts),
      EstimatedEndValueOfProperty: toDecimal(EstimatedEndValueOfProperty),
      EstimatedSpending: toDecimal(EstimatedSpending),
      CurrentValue: toDecimal(CurrentValue),
      OwnOrPurchase: normalizeOwnOrPurchase(OwnOrPurchase),
      OriginalPurchaseDate: toString(OriginalPurchaseDate), // ISO 8601 string
      LandTotalOtherCosts: toDecimal(LandTotalOtherCosts),
      LandOrProperty: normalizeLandOrProperty(LandOrProperty),
      PropertyClass: toString(PropertyClass),
      LoanTerm: toInt(LoanTerm),
      NetLoanRequired: toDecimal(NetLoanRequired),
      MaxLoanRequired: toBool(MaxLoanRequired)
    };

    console.log('📤 Calling Brickflow Bridging Purchase/Refinance API with data:', JSON.stringify(brickflowRequestBody, null, 2));

    // Call Brickflow API
    const requestHeaders = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${bearerToken}`
    };

    const brickflowResponse = await fetch('https://loansourcedemo2.ccqltd.com/api/external/v1/bridgingPurchaseOrRefinance', {
      method: 'PUT',
      headers: requestHeaders,
      body: JSON.stringify(brickflowRequestBody)
    });

    // Get response text first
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
      responseInfo: brickflowData.ResponseInfo
    });

    // Return the response to frontend
    res.status(200).json({
      success: true,
      data: brickflowData
    });

    // =====================================================
    // Store form data in bridging_finance_applications table
    // AND store API response in bridging_loan_searches and bridging_loan_results tables
    // This runs AFTER response is sent - completely non-blocking and won't affect the API call
    // =====================================================
    // Store all needed variables locally to avoid closure issues
    const storageData = {
      supabaseService: supabaseService,
      authHeader: req.headers.authorization,
      externalRequestRefValue: externalRequestRefValue,
      externalSearchRefValue: externalSearchRefValue,
      PropertyLocation: PropertyLocation,
      PurchasePrice: PurchasePrice,
      PurchaseCosts: PurchaseCosts,
      EstimatedEndValueOfProperty: EstimatedEndValueOfProperty,
      EstimatedSpending: EstimatedSpending,
      CurrentValue: CurrentValue,
      OwnOrPurchase: OwnOrPurchase,
      OriginalPurchaseDate: OriginalPurchaseDate,
      LandTotalOtherCosts: LandTotalOtherCosts,
      LandOrProperty: LandOrProperty,
      PropertyClass: PropertyClass,
      LoanTerm: LoanTerm,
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
      // API response data for storage
      brickflowData: brickflowData
    };

    // Run storage completely asynchronously - won't block or interfere
    setImmediate(async () => {
      console.log('🚀 Starting data storage process for bridging purchase-refinance...');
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
            .from('bridging_finance_applications')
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

        // Normalize OwnOrPurchase for database storage (table expects 'already-own' or 'purchase')
        const normalizeOwnOrPurchaseForDB = (value: any): string => {
          if (!value) return 'already-own';
          const normalized = String(value).trim().toLowerCase();
          if (normalized === 'own' || normalized === 'already-own') return 'already-own';
          if (normalized === 'purchase' || normalized === 'purchasing') return 'purchase';
          return 'already-own';
        };

        // Normalize LandOrProperty for database storage (table expects lowercase 'property' or 'land')
        const normalizeLandOrPropertyForDB = (value: any): string => {
          if (!value) return 'property';
          const normalized = String(value).trim().toLowerCase();
          if (normalized === 'property' || normalized === 'land') return normalized;
          return 'property';
        };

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
          // Use case
          use_case: 'purchase-refinance',
          // Property details
          property_location: toString(storageData.PropertyLocation),
          property_class: toString(storageData.PropertyClass),
          own_or_purchase: normalizeOwnOrPurchaseForDB(storageData.OwnOrPurchase),
          land_or_property: normalizeLandOrPropertyForDB(storageData.LandOrProperty),
          current_value: toDecimal(storageData.CurrentValue),
          purchase_price: toDecimal(storageData.PurchasePrice),
          purchase_costs: toDecimal(storageData.PurchaseCosts),
          // Additional fields for purchase-refinance use case
          estimated_end_value: toDecimal(storageData.EstimatedEndValueOfProperty),
          estimated_spending: toDecimal(storageData.EstimatedSpending),
          original_purchase_date: storageData.OriginalPurchaseDate 
            ? new Date(storageData.OriginalPurchaseDate).toISOString() 
            : null,
          land_total_other_costs: toDecimal(storageData.LandTotalOtherCosts),
          // Loan requirements
          loan_term: toInt(storageData.LoanTerm),
          max_loan_available: toBool(storageData.MaxLoanRequired),
          net_loan_required: toDecimal(storageData.NetLoanRequired),
          // New project readiness fields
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
        console.log('📦 Attempting to insert into bridging_finance_applications table...');

        // Store in bridging_finance_applications table
        const { data: storedRecord, error: storeError } = await storageData.supabaseService
          .from('bridging_finance_applications')
          .insert(formData)
          .select()
          .single();

        if (storeError) {
          console.error('❌ Error storing bridging finance application:');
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
          console.log('✅ Successfully stored bridging finance application');
          console.log('✅ Stored record ID:', storedRecord?.id);
          
          // Store API response in bridging_loan_searches and bridging_loan_results tables
          if (storageData.brickflowData) {
            console.log('📦 Starting to store API response (loan results)...');
            console.log('📦 Has brickflowData:', !!storageData.brickflowData);
            console.log('📦 Results count:', storageData.brickflowData?.Results?.length || 0);
            
            try {
              const storeResult = await storeBridgingLoanResults({
                supabaseService: storageData.supabaseService,
                userEmail: userEmail,
                userId: UserId || null,
                externalRequestRef: storageData.externalRequestRefValue,
                apiResponse: storageData.brickflowData,
                bridgingFinanceId: storedRecord.id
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
    console.error('❌ Error in bridging purchase-refinance route:', error);
    
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        error: error.message || 'Internal server error',
        message: error.message || 'Internal Server Error'
      });
    }
  }
});

/**
 * POST /api/bridging/developer-exit
 * Search for bridging finance developer exit options via Brickflow API
 */
router.post('/developer-exit', async (req: Request, res: Response) => {
  try {
    // Extract form fields
    const {
      ExternalRequestRef,
      ExternalSearchRef,
      PropertyLocation,
      CurrentValue,
      PropertyClass,
      LoanTerm,
      NetLoanRequired,
      MaxLoanRequired,
      RefinancedUnits,
      // Additional fields for storage
      FirstName,
      LastName,
      Email,
      Contact,
      ProjectName,
      HasPropertyDeal,            // string - new project readiness field
      TargetTimeframe,            // string - new project readiness field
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

    // Normalize PropertyLocation - API expects capitalized format like "London", "North West", etc.
    const normalizePropertyLocation = (value: any): string => {
      if (!value) return 'London';
      const locationMap: { [key: string]: string } = {
        'london': 'London',
        'north-west': 'North West',
        'midlands': 'Midlands',
        'east-anglia': 'East Anglia',
        'south-east': 'South East',
        'south-west': 'South West',
        'north-east': 'North East',
        'wales': 'Wales',
        'scotland': 'Scotland',
        'northern-ireland': 'Northern Ireland'
      };
      const normalized = String(value).trim().toLowerCase();
      return locationMap[normalized] || value;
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

    const brickflowRequestBody = {
      ExternalRequestRef: externalRequestRefValue,
      ExternalSearchRef: externalSearchRefValue,
      PropertyLocation: normalizePropertyLocation(PropertyLocation),
      CurrentValue: toDecimal(CurrentValue),
      PropertyClass: toString(PropertyClass),
      LoanTerm: toInt(LoanTerm),
      NetLoanRequired: toDecimal(NetLoanRequired),
      MaxLoanRequired: toBool(MaxLoanRequired),
      RefinancedUnits: toInt(RefinancedUnits)
    };

    console.log('📤 Calling Brickflow Bridging Developer Exit API with data:', JSON.stringify(brickflowRequestBody, null, 2));

    // Call Brickflow API
    const requestHeaders = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${bearerToken}`
    };

    const brickflowResponse = await fetch('https://loansourcedemo2.ccqltd.com/api/external/v1/bridgingDeveloperExit', {
      method: 'PUT',
      headers: requestHeaders,
      body: JSON.stringify(brickflowRequestBody)
    });

    // Get response text first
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
      responseInfo: brickflowData.ResponseInfo
    });

    // Return the response to frontend
    res.status(200).json({
      success: true,
      data: brickflowData
    });

    // =====================================================
    // Store form data in bridging_finance_applications table
    // AND store API response in bridging_loan_searches and bridging_loan_results tables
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
      PropertyClass: PropertyClass,
      LoanTerm: LoanTerm,
      NetLoanRequired: NetLoanRequired,
      MaxLoanRequired: MaxLoanRequired,
      RefinancedUnits: RefinancedUnits,
      // Additional fields for storage
      FirstName: FirstName,
      LastName: LastName,
      Email: Email,
      Contact: Contact,
      ProjectName: ProjectName,
      HasPropertyDeal: HasPropertyDeal,
      TargetTimeframe: TargetTimeframe,
      // API response data for storage
      brickflowData: brickflowData
    };

    // Run storage completely asynchronously - won't block or interfere
    setImmediate(async () => {
      console.log('🚀 Starting data storage process for bridging developer-exit...');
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
            .from('bridging_finance_applications')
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
          // Use case
          use_case: 'developer-exit',
          // Property details
          property_location: toString(storageData.PropertyLocation),
          property_class: toString(storageData.PropertyClass),
          current_value: toDecimal(storageData.CurrentValue),
          // Developer exit specific field
          refinanced_units: toInt(storageData.RefinancedUnits),
          // Loan requirements
          loan_term: toInt(storageData.LoanTerm),
          max_loan_available: toBool(storageData.MaxLoanRequired),
          net_loan_required: toDecimal(storageData.NetLoanRequired),
          // New project readiness fields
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
        console.log('📦 Attempting to insert into bridging_finance_applications table...');

        // Store in bridging_finance_applications table
        const { data: storedRecord, error: storeError } = await storageData.supabaseService
          .from('bridging_finance_applications')
          .insert(formData)
          .select()
          .single();

        if (storeError) {
          console.error('❌ Error storing bridging finance application:');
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
          console.log('✅ Successfully stored bridging finance application');
          console.log('✅ Stored record ID:', storedRecord?.id);
          
          // Store API response in bridging_loan_searches and bridging_loan_results tables
          if (storageData.brickflowData) {
            console.log('📦 Starting to store API response (loan results)...');
            console.log('📦 Has brickflowData:', !!storageData.brickflowData);
            console.log('📦 Results count:', storageData.brickflowData?.Results?.length || 0);
            
            try {
              const storeResult = await storeBridgingLoanResults({
                supabaseService: storageData.supabaseService,
                userEmail: userEmail,
                userId: UserId || null,
                externalRequestRef: storageData.externalRequestRefValue,
                apiResponse: storageData.brickflowData,
                bridgingFinanceId: storedRecord.id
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
    console.error('❌ Error in bridging developer-exit route:', error);
    
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        error: error.message || 'Internal server error',
        message: error.message || 'Internal Server Error'
      });
    }
  }
});

/**
 * POST /api/bridging/refurbishment
 * Search for bridging finance refurbishment options via Brickflow API
 */
router.post('/refurbishment', async (req: Request, res: Response) => {
  try {
    // Extract form fields
    const {
      ExternalRequestRef,
      ExternalSearchRef,
      PropertyLocation,
      CurrentValue,
      OwnOrPurchase,
      LandOrProperty,
      OriginalPurchaseDate,
      PropertyClass,
      RefurbishmentLevel,
      BuildCosts,
      PurchasePrice,
      PurchaseCosts,
      EstimatedEndValueOfProperty,
      LoanTerm,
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

    // Normalize OwnOrPurchase - API expects "Own" or "Purchasing"
    const normalizeOwnOrPurchase = (value: any): string => {
      if (!value) return 'Own';
      const normalized = String(value).trim();
      if (normalized.toLowerCase() === 'already-own' || normalized.toLowerCase() === 'own') return 'Own';
      if (normalized.toLowerCase() === 'purchase' || normalized.toLowerCase() === 'purchasing') return 'Purchasing';
      if (normalized === 'Own' || normalized === 'Purchasing') return normalized;
      return 'Own';
    };

    // Normalize PropertyLocation - API expects capitalized format like "London", "North West", etc.
    const normalizePropertyLocation = (value: any): string => {
      if (!value) return 'London';
      const locationMap: { [key: string]: string } = {
        'london': 'London',
        'north-west': 'North West',
        'midlands': 'Midlands',
        'east-anglia': 'East Anglia',
        'south-east': 'South East',
        'south-west': 'South West',
        'north-east': 'North East',
        'wales': 'Wales',
        'scotland': 'Scotland',
        'northern-ireland': 'Northern Ireland'
      };
      const normalized = String(value).trim().toLowerCase();
      return locationMap[normalized] || value;
    };

    // Normalize LandOrProperty - API expects "Property" or "Land" (capitalized)
    const normalizeLandOrProperty = (value: any): string => {
      if (!value) return 'Property';
      const normalized = String(value).trim();
      if (normalized.toLowerCase() === 'property') return 'Property';
      if (normalized.toLowerCase() === 'land') return 'Land';
      return normalized; // Return as-is if already capitalized
    };

    // Normalize RefurbishmentLevel - API expects "Light", "Medium", or "Heavy" (capitalized)
    const normalizeRefurbishmentLevel = (value: any): string | null => {
      if (!value) return null;
      const normalized = String(value).trim();
      if (normalized.toLowerCase() === 'light') return 'Light';
      if (normalized.toLowerCase() === 'medium') return 'Medium';
      if (normalized.toLowerCase() === 'heavy') return 'Heavy';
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

    // Build request body conditionally - only include OriginalPurchaseDate if it has a value
    const originalPurchaseDateValue = toString(OriginalPurchaseDate);
    const brickflowRequestBody: any = {
      ExternalRequestRef: externalRequestRefValue,
      ExternalSearchRef: externalSearchRefValue,
      PropertyLocation: normalizePropertyLocation(PropertyLocation),
      CurrentValue: toDecimal(CurrentValue),
      OwnOrPurchase: normalizeOwnOrPurchase(OwnOrPurchase),
      LandOrProperty: normalizeLandOrProperty(LandOrProperty),
      PropertyClass: toString(PropertyClass),
      RefurbishmentLevel: normalizeRefurbishmentLevel(RefurbishmentLevel),
      BuildCosts: toDecimal(BuildCosts),
      PurchasePrice: toDecimal(PurchasePrice),
      PurchaseCosts: toDecimal(PurchaseCosts),
      EstimatedEndValueOfProperty: toDecimal(EstimatedEndValueOfProperty),
      LoanTerm: toInt(LoanTerm),
      NetLoanRequired: toDecimal(NetLoanRequired),
      MaxLoanRequired: toBool(MaxLoanRequired)
    };

    // Only include OriginalPurchaseDate if it has a valid value (not null/undefined)
    if (originalPurchaseDateValue !== null && originalPurchaseDateValue !== undefined) {
      brickflowRequestBody.OriginalPurchaseDate = originalPurchaseDateValue;
    }

    // Log the exact request body that will be sent
    const requestBodyString = JSON.stringify(brickflowRequestBody);
    console.log('📤 Calling Brickflow Bridging Refurbishment API with data:', JSON.stringify(brickflowRequestBody, null, 2));
    console.log('📤 Request body string (exact):', requestBodyString);
    console.log('📤 Request details:', {
      method: 'PUT',
      url: 'https://loansourcedemo2.ccqltd.com/api/external/v1/bridgingRefurbishment',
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

    const brickflowResponse = await fetch('https://loansourcedemo2.ccqltd.com/api/external/v1/bridgingRefurbishment', {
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
      responseInfo: brickflowData.ResponseInfo
    });

    // Return the response to frontend
    res.status(200).json({
      success: true,
      data: brickflowData
    });

    // =====================================================
    // Store form data in bridging_finance_applications table
    // AND store API response in bridging_loan_searches and bridging_loan_results tables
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
      LandOrProperty: LandOrProperty,
      OriginalPurchaseDate: OriginalPurchaseDate,
      PropertyClass: PropertyClass,
      RefurbishmentLevel: RefurbishmentLevel,
      BuildCosts: BuildCosts,
      PurchasePrice: PurchasePrice,
      PurchaseCosts: PurchaseCosts,
      EstimatedEndValueOfProperty: EstimatedEndValueOfProperty,
      LoanTerm: LoanTerm,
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
      // API response data for storage
      brickflowData: brickflowData
    };

    // Run storage completely asynchronously - won't block or interfere
    setImmediate(async () => {
      console.log('🚀 Starting data storage process for bridging refurbishment...');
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
            .from('bridging_finance_applications')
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

        // Normalize OwnOrPurchase for database storage (table expects 'already-own' or 'purchase')
        const normalizeOwnOrPurchaseForDB = (value: any): string => {
          if (!value) return 'already-own';
          const normalized = String(value).trim().toLowerCase();
          if (normalized === 'own' || normalized === 'already-own') return 'already-own';
          if (normalized === 'purchase' || normalized === 'purchasing') return 'purchase';
          return 'already-own';
        };

        // Normalize LandOrProperty for database storage (table expects lowercase 'property' or 'land')
        const normalizeLandOrPropertyForDB = (value: any): string => {
          if (!value) return 'property';
          const normalized = String(value).trim().toLowerCase();
          if (normalized === 'property' || normalized === 'land') return normalized;
          return 'property';
        };

        // Normalize RefurbishmentLevel for database storage (table expects lowercase 'light', 'medium', or 'heavy')
        const normalizeRefurbishmentLevelForDB = (value: any): string | null => {
          if (!value) return null;
          const normalized = String(value).trim().toLowerCase();
          if (normalized === 'light' || normalized === 'medium' || normalized === 'heavy') return normalized;
          return null;
        };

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
          // Use case
          use_case: 'refurbishment',
          // Property details
          property_location: toString(storageData.PropertyLocation),
          property_class: toString(storageData.PropertyClass),
          own_or_purchase: normalizeOwnOrPurchaseForDB(storageData.OwnOrPurchase),
          land_or_property: normalizeLandOrPropertyForDB(storageData.LandOrProperty),
          current_value: toDecimal(storageData.CurrentValue),
          purchase_price: toDecimal(storageData.PurchasePrice),
          purchase_costs: toDecimal(storageData.PurchaseCosts),
          // Refurbishment specific fields
          refurbishment_level: normalizeRefurbishmentLevelForDB(storageData.RefurbishmentLevel),
          build_refurbishment_costs: toDecimal(storageData.BuildCosts),
          // Additional fields for refurbishment use case
          estimated_end_value: toDecimal(storageData.EstimatedEndValueOfProperty),
          original_purchase_date: storageData.OriginalPurchaseDate 
            ? new Date(storageData.OriginalPurchaseDate).toISOString() 
            : null,
          // Loan requirements
          loan_term: toInt(storageData.LoanTerm),
          max_loan_available: toBool(storageData.MaxLoanRequired),
          net_loan_required: toDecimal(storageData.NetLoanRequired),
          // New project readiness fields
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
        console.log('📦 Attempting to insert into bridging_finance_applications table...');

        // Store in bridging_finance_applications table
        const { data: storedRecord, error: storeError } = await storageData.supabaseService
          .from('bridging_finance_applications')
          .insert(formData)
          .select()
          .single();

        if (storeError) {
          console.error('❌ Error storing bridging finance application:');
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
          console.log('✅ Successfully stored bridging finance application');
          console.log('✅ Stored record ID:', storedRecord?.id);
          
          // Store API response in bridging_loan_searches and bridging_loan_results tables
          if (storageData.brickflowData) {
            console.log('📦 Starting to store API response (loan results)...');
            console.log('📦 Has brickflowData:', !!storageData.brickflowData);
            console.log('📦 Results count:', storageData.brickflowData?.Results?.length || 0);
            
            try {
              const storeResult = await storeBridgingLoanResults({
                supabaseService: storageData.supabaseService,
                userEmail: userEmail,
                userId: UserId || null,
                externalRequestRef: storageData.externalRequestRefValue,
                apiResponse: storageData.brickflowData,
                bridgingFinanceId: storedRecord.id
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
    console.error('❌ Error in bridging refurbishment route:', error);
    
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

