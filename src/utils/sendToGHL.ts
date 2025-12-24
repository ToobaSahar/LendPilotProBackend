/**
 * Send data to GoHighLevel (GHL) webhook endpoint
 * @param webhookUrl - The GHL webhook URL
 * @param payload - The payload to send (should include all form data plus id and lead_status)
 * @returns Promise with success status and any error message
 */
export async function sendToGHL(
  webhookUrl: string,
  payload: any
): Promise<{ success: boolean; error?: string }> {
  try {
    console.log('📤 Sending data to GHL webhook...');
    console.log('📤 Webhook URL:', webhookUrl);
    console.log('📤 Payload:', JSON.stringify(payload, null, 2));

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('❌ GHL webhook error:', {
        status: response.status,
        statusText: response.statusText,
        error: errorText
      });
      return {
        success: false,
        error: `GHL webhook error: ${response.status} ${response.statusText}`
      };
    }

    const responseText = await response.text();
    console.log('✅ GHL webhook response:', responseText);
    
    return { success: true };
  } catch (error: any) {
    console.error('❌ Exception sending to GHL webhook:', error);
    console.error('❌ Error message:', error.message);
    console.error('❌ Error stack:', error.stack);
    return {
      success: false,
      error: error.message || 'Unknown error sending to GHL webhook'
    };
  }
}



