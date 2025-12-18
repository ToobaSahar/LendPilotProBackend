/**
 * Calculate lead status based on form field values
 * 
 * Conditions:
 * - "hot": has_property_deal = "Yes, I have a property / offer / project" 
 *          AND target_timeframe = "0-30 Days" 
 *          AND net_loan_required > 100000
 * 
 * - "warm": has_property_deal = "Yes, I have a property / offer / project" 
 *           AND target_timeframe = "30-90 Days" 
 *           AND net_loan_required > 60000 AND net_loan_required <= 100000
 * 
 * - "cold": has_property_deal = "No, I'm still looking"
 *           OR (has_property_deal = "Yes, I have a property / offer / project" 
 *               AND target_timeframe = "90+ Days")
 * 
 * @param {string} hasPropertyDeal - Value from "Do you have a property/deal right now?" field
 * @param {string} targetTimeframe - Value from "What is your target time frame?" field
 * @param {number|string} netLoanRequired - Net loan required value (numeric)
 * @returns {string|null} - 'hot', 'warm', 'cold', or null if conditions don't match
 */
export function calculateLeadStatus(
  hasPropertyDeal: string | null | undefined,
  targetTimeframe: string | null | undefined,
  netLoanRequired: number | string | null | undefined
): string | null {
  // Convert netLoanRequired to number if it's a string
  const netLoanNum = typeof netLoanRequired === 'string' 
    ? parseFloat(netLoanRequired.toString().replace(/,/g, '')) || 0
    : (netLoanRequired || 0);

  // Normalize hasPropertyDeal value
  const hasDeal = hasPropertyDeal ? String(hasPropertyDeal).trim() : '';
  const hasDealYes = hasDeal === 'Yes, I have a property / offer / project';
  const hasDealNo = hasDeal === "No, I'm still looking";

  // Normalize targetTimeframe value
  const timeframe = targetTimeframe ? String(targetTimeframe).trim() : '';

  // Check for "cold" status first
  // Condition 1: has_property_deal = "No, I'm still looking"
  if (hasDealNo) {
    return 'cold';
  }
  
  // Condition 2: has_property_deal = "Yes" AND target_timeframe = "90+ Days"
  if (hasDealYes && timeframe === '90+ Days') {
    return 'cold';
  }

  // Check for "hot" status
  if (hasDealYes && timeframe === '0-30 Days' && netLoanNum > 100000) {
    return 'hot';
  }

  // Check for "warm" status
  if (hasDealYes && timeframe === '30-90 Days' && netLoanNum > 60000 && netLoanNum <= 100000) {
    return 'warm';
  }

  // If none of the conditions match, return null (will be stored as NULL in database)
  return null;
}




