/**
 * NexusBroker — Billing & Subscription Management
 * Handles Stripe integration, metered usage reporting, and plan enforcement.
 */
import Stripe from 'stripe';
import cron from 'node-cron';
import config from '../config/index.js';
import { getDb } from './database.js';

let stripe = null;
if (config.billing.stripeSecretKey) {
  stripe = new Stripe(config.billing.stripeSecretKey);
}

/**
 * Report metered usage to Stripe for all organizations
 * This should run periodically (e.g., every hour or daily)
 */
export async function reportUsageToStripe() {
  if (!stripe) return console.log('[Billing] Stripe not configured, skipping usage report');

  const db = getDb();
  const orgs = db.prepare('SELECT id, stripe_customer_id, plan FROM organizations WHERE stripe_customer_id IS NOT NULL').all();

  console.log(`[Billing] Starting usage report for ${orgs.length} organizations...`);

  for (const org of orgs) {
    try {
      // Get total cost for the last 24 hours that hasn't been reported yet
      // In a real prod environment, we would track 'last_reported_at' per org
      const usage = db.prepare(`
        SELECT SUM(total_cost_usd) as cost 
        FROM request_log 
        WHERE org_id = ? AND timestamp >= datetime('now', '-1 day')
      `).get(org.id);

      const costCents = Math.round((usage.cost || 0) * 100);
      
      if (costCents > 0) {
        // Record usage in Stripe (assuming metered billing on a subscription item)
        // Note: This requires the org to have an active subscription
        const subscriptions = await stripe.subscriptions.list({
          customer: org.stripe_customer_id,
          status: 'active',
          limit: 1
        });

        if (subscriptions.data.length > 0) {
          const subItem = subscriptions.data[0].items.data.find(item => item.price.id === config.billing.meteredPriceId);
          
          if (subItem) {
            await stripe.subscriptionItems.createUsageRecord(subItem.id, {
              quantity: costCents,
              timestamp: Math.floor(Date.now() / 1000),
              action: 'set' // or 'increment' depending on how you calculate the 'usage.cost'
            });
            console.log(`[Billing] Reported ${costCents} cents for org ${org.id}`);
          }
        }
      }
    } catch (err) {
      console.error(`[Billing] Failed to report usage for org ${org.id}:`, err.message);
    }
  }
}

/**
 * Create a Stripe customer for a new organization
 */
export async function createStripeCustomer(orgId, name, email) {
  if (!stripe) return null;

  try {
    const customer = await stripe.customers.create({
      name,
      email,
      metadata: { orgId }
    });

    const db = getDb();
    db.prepare('UPDATE organizations SET stripe_customer_id = ? WHERE id = ?').run(customer.id, orgId);
    
    return customer.id;
  } catch (err) {
    console.error(`[Billing] Failed to create Stripe customer for org ${orgId}:`, err.message);
    return null;
  }
}

/**
 * Initialize billing background tasks
 */
export function initBillingTasks() {
  // Sync usage every day at midnight
  cron.schedule('0 0 * * *', () => {
    reportUsageToStripe();
  });
  
  console.log('✓ Billing background tasks initialized');
}

export default {
  reportUsageToStripe,
  createStripeCustomer,
  initBillingTasks
};
