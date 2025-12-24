/**
 * Calculate lead status based on form field values
 *  * 🔥 HOT LEADS (Yes property ONLY – high urgency and/or high value):
 * - Yes property + 0–30 Days + £100,000+ → 🔥 HOT
 * - Yes property + 0–30 Days + £60k–£100k → 🔥 HOT
 * - Yes property + 30–90 Days + £100,000+ → 🔥 HOT
 * 
 * 🟧 WARM LEADS (Yes property ONLY – lower urgency and/or lower value):
 * - Yes property + 30–90 Days + £60k–£100k → 🟧 WARM
 * - Yes property + 30–90 Days + <£60k → 🟧 WARM
 * - Yes property + 90+ Days + £100,000+ → 🟧 WARM
 * - Yes property + 0–30 Days + <£60k → 🟧 WARM
 * - Yes property + 90+ Days + £60k–£100k → 🟧 WARM
 * - Yes property + 90+ Days + <£60k → 🟧 WARM
 * 
 * 🟦 COLD LEADS (ONLY because they do NOT have a property):
 * - No property + any timeframe + any loan amount → 🟦 COLD
 * 
 * Key point: Even if the deal is small or far away, having a property = never cold.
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
    ? parseFloat(netLoanRequired.toString().replace(/,/g, '').replace(/£/g, '')) || 0
    : (netLoanRequired || 0);

  // Normalize hasPropertyDeal value
  const hasDeal = hasPropertyDeal ? String(hasPropertyDeal).trim() : '';
  // Handle both formats: with spaces "Yes, I have a property / offer / project" and without "Yes, I have a property/offer/project"
  const hasDealYes = hasDeal === 'Yes, I have a property / offer / project' || 
                      hasDeal === 'Yes, I have a property/offer/project' ||
                      hasDeal.toLowerCase().includes('yes, i have a property');
  // Handle both escaped and unescaped apostrophe formats
  const hasDealNo = hasDeal === "No, I'm still looking" || 
                     hasDeal === 'No, I\'m still looking' ||
                     (hasDeal.toLowerCase().includes('no, i') && hasDeal.toLowerCase().includes('still looking'));

  // Normalize targetTimeframe value (case-insensitive matching)
  const timeframe = targetTimeframe ? String(targetTimeframe).trim() : '';
  const timeframeLower = timeframe.toLowerCase();

  // 🟦 COLD LEADS: No property + any timeframe + any loan amount → COLD
  if (hasDealNo) {
    return 'cold';
  }

  // If no property deal is set, return null (can't determine status)
  if (!hasDealYes) {
    return null;
  }

  // 🔥 HOT LEADS (Yes property ONLY)
  // Yes property + 0–30 Days + £100,000+ → 🔥 HOT
  if ((timeframe === '0-30 Days' || timeframeLower === '0-30 days') && netLoanNum >= 100000) {
    return 'hot';
  }

  // Yes property + 0–30 Days + £60k–£100k → 🔥 HOT
  if ((timeframe === '0-30 Days' || timeframeLower === '0-30 days') && netLoanNum >= 60000 && netLoanNum < 100000) {
    return 'hot';
  }

  // Yes property + 30–90 Days + £100,000+ → 🔥 HOT
  if ((timeframe === '30-90 Days' || timeframeLower === '30-90 days') && netLoanNum >= 100000) {
    return 'hot';
  }

  // 🟧 WARM LEADS (Yes property ONLY - all other combinations)
  // Yes property + 30–90 Days + £60k–£100k → 🟧 WARM
  if ((timeframe === '30-90 Days' || timeframeLower === '30-90 days') && netLoanNum >= 60000 && netLoanNum < 100000) {
    return 'warm';
  }

  // Yes property + 30–90 Days + <£60k → 🟧 WARM
  if ((timeframe === '30-90 Days' || timeframeLower === '30-90 days') && netLoanNum < 60000) {
    return 'warm';
  }

  // Yes property + 90+ Days + £100,000+ → 🟧 WARM
  if ((timeframe === '90+ Days' || timeframeLower === '90+ days') && netLoanNum >= 100000) {
    return 'warm';
  }

  // Yes property + 0–30 Days + <£60k → 🟧 WARM
  if ((timeframe === '0-30 Days' || timeframeLower === '0-30 days') && netLoanNum < 60000) {
    return 'warm';
  }

  // Yes property + 90+ Days + £60k–£100k → 🟧 WARM
  if ((timeframe === '90+ Days' || timeframeLower === '90+ days') && netLoanNum >= 60000 && netLoanNum < 100000) {
    return 'warm';
  }

  // Yes property + 90+ Days + <£60k → 🟧 WARM
  if ((timeframe === '90+ Days' || timeframeLower === '90+ days') && netLoanNum < 60000) {
    return 'warm';
  }

  // If none of the conditions match, return null (will be stored as NULL in database)
  return null;
}




