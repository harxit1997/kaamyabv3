// One Sarvam chat completion to prove the API key works.
// Run: npm run sarvam:check   (reads SARVAM_API_KEY from .env; the key is never printed)
import { SarvamAIClient } from 'sarvamai';

const apiSubscriptionKey = process.env.SARVAM_API_KEY?.trim();
if (!apiSubscriptionKey) {
  console.error('SARVAM_API_KEY is empty. Paste your key into .env and run this again.');
  process.exit(1);
}

const client = new SarvamAIClient({ apiSubscriptionKey });
const response = await client.chat.completions({
  model: 'sarvam-105b-conversations',
  messages: [{ role: 'user', content: 'नमस्ते! एक वाक्य में बताइए कि आप कौन हैं।' }],
});
console.log(response.choices[0]?.message?.content);
