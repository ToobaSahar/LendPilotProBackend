/**
 * EXAMPLE: Modified development route with loan results storage
 * 
 * Copy this code into your actual backend/routes/development.js file
 * Replace the existing route handler with this enhanced version
 */

const express = require('express');
const router = express.Router();
const { createClient } = require('@supabase/supabase-js');
const {
  storeDevelopmentLoanResults,
  linkSearchWithFinanceApplication,
  getUserIdFromToken
} = require('../utils/storeDevelopmentLoanResults');

// Service role client for database operations
const supabaseService = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

/**
 * POST /api/development/search
 * Search for development finance options via Brickflow API
 * Stores results in database for authenticated users to view
 */
router.post('/search', async (req, res) => {
  try {
    // Extract form fields
    const {
      ExternalRequestRef,
      ExternalSearchRef,
      PurchasePrice,
      PurchaseCosts,
      OwnOrPurchase,
      LandCosts,
      BuildCost,
      GDV,
      BuildTerm,
      AdditionalOngoingCosts,
      LoanTerm,
      MaxLoanRequired,
      NetLoanRequired,
      PropertyLocation,
      PropertyClass
    } = req.body;

    // ... existing validation code ...
    // (Keep all your existing validation logic here)

    // Get Bearer token from environment
    const bearerToken = process.env.BRICKFLOW_API_TOKEN;
    if (!bearerToken) {
      console.error('❌ BRICKFLOW_API_TOKEN not configured');
      return res.status(500).json({
        success: false,
        error: 'Brickflow API token not configured'
      });
    }

    // Extract user ID from JWT token (if provided)
    const authHeader = req.headers.authorization;
    const userId = await getUserIdFromToken(supabaseService, authHeader);

    // Prepare request body for Brickflow API
    // ... existing API call preparation code ...

    const brickflowRequestBody = {
      ExternalRequestRef: ExternalRequestRef,
      ExternalSearchRef: ExternalSearchRef,
      PurchasePrice: toDecimal(PurchasePrice),
      LandCosts: toDecimal(LandCosts),
      BuildCost: toDecimal(BuildCost),
      PurchaseCosts: toDecimal(PurchaseCosts),
      PropertyLocation: toString(PropertyLocation),
      PropertyClass: toString(PropertyClass),
      AdditionalOngoingCosts: toDecimal(AdditionalOngoingCosts),
      GDV: toDecimal(GDV),
      BuildTerm: toInt(BuildTerm),
      OwnOrPurchase: normalizeOwnOrPurchase(OwnOrPurchase),
      LoanTerm: toInt(LoanTerm),
      MaxLoanRequired: toBool(MaxLoanRequired),
      NetLoanRequired: toDecimal(NetLoanRequired)
    };

    // Call Brickflow API
    const brickflowResponse = await fetch('https://loansourcedemo2.ccqltd.com/api/external/v1/development', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${bearerToken}`
      },
      body: JSON.stringify(brickflowRequestBody)
    });

    const responseText = await brickflowResponse.text();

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
    } catch (parseError) {
      console.error('❌ Failed to parse Brickflow API response:', parseError);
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

    // =====================================================
    // STORE API RESPONSE IN DATABASE
    // =====================================================
    if (userId && brickflowData.Results) {
      console.log('💾 Storing loan results in database for user:', userId);

      // Store the search results
      const storeResult = await storeDevelopmentLoanResults({
        supabaseService,
        userId,
        externalRequestRef: ExternalRequestRef,
        apiResponse: brickflowData,
        developmentFinanceId: null // Will be linked if needed
      });

      if (storeResult.success) {
        console.log(`✅ Successfully stored ${storeResult.resultsCount} loan results`);
        
        // Optionally link with development finance application
        if (storeResult.searchId) {
          const linkResult = await linkSearchWithFinanceApplication({
            supabaseService,
            searchId: storeResult.searchId,
            externalRequestRef: ExternalRequestRef,
            userId: userId
          });

          if (linkResult.success) {
            console.log('✅ Linked search with finance application');
          }
        }
      } else {
        console.error('❌ Failed to store loan results:', storeResult.error);
        // Don't fail the request - continue even if storage fails
      }
    } else {
      if (!userId) {
        console.warn('⚠️ No user ID found - results will not be stored');
      }
      if (!brickflowData.Results) {
        console.warn('⚠️ No results in API response - nothing to store');
      }
    }

    // Return the response to frontend
    res.status(200).json({
      success: true,
      data: brickflowData
    });

  } catch (error) {
    console.error('❌ Error in development search:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: error.message
    });
  }
});

module.exports = router;



































