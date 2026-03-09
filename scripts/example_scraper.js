#!/usr/bin/env node
/**
 * Example: Scraping Cloudflare-protected auction site
 * Uses Stagehand + Browserbase + Gemini
 * 
 * Usage: 
 *   export BROWSERBASE_API_KEY=xxx
 *   export BROWSERBASE_PROJECT_ID=xxx
 *   export GOOGLE_GENERATIVE_AI_API_KEY=xxx
 *   node example_scraper.js
 */

import { Stagehand } from '@browserbasehq/stagehand';
import fs from 'fs';

// Configuration
const CONFIG = {
  searchUrl: 'https://carsandbids.com/past-auctions/?q=porsche',
  outputFile: './scraped_results.json',
  maxItems: 20,
  scrollCount: 5,
};

async function scrape() {
  console.log('🚀 Starting Browserbase scraper...');
  
  // Initialize Stagehand with Browserbase cloud
  const stagehand = new Stagehand({
    env: 'BROWSERBASE',
    apiKey: process.env.BROWSERBASE_API_KEY,
    projectId: process.env.BROWSERBASE_PROJECT_ID,
    model: {
      modelName: 'google/gemini-3-flash-preview',
      apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    },
  });
  
  try {
    await stagehand.init();
    console.log('✅ Stagehand initialized');
    
    const page = stagehand.context.pages()[0] || await stagehand.context.newPage();
    
    // Navigate to search page
    console.log(`📍 Navigating to ${CONFIG.searchUrl}`);
    await page.goto(CONFIG.searchUrl);
    await page.waitForTimeout(5000);
    
    // Check for Cloudflare challenge
    const title = await page.title();
    console.log(`📄 Page title: ${title}`);
    
    if (title.toLowerCase().includes('moment') || title.toLowerCase().includes('cloudflare')) {
      console.log('⏳ Cloudflare challenge detected, waiting...');
      await page.waitForTimeout(10000);
    }
    
    // Scroll to load more content
    console.log('📜 Scrolling to load more results...');
    for (let i = 0; i < CONFIG.scrollCount; i++) {
      await page.evaluate(() => window.scrollBy(0, window.innerHeight));
      await page.waitForTimeout(800);
    }
    
    // Extract listings using AI
    console.log('🤖 Extracting data with Gemini...');
    const extraction = await stagehand.extract(`
      Look at this search results page showing auction listings.
      
      For each item visible, extract:
      [
        {
          "title": "Full item title",
          "price": 12345,
          "url": "https://full-url-to-item",
          "status": "sold" or "active"
        }
      ]
      
      Include all items you can see on the page.
      Price should be a number without currency symbols.
      Return ONLY a valid JSON array.
    `);
    
    // Parse results
    let listings = [];
    try {
      const jsonMatch = extraction?.extraction?.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        listings = JSON.parse(jsonMatch[0]);
      }
    } catch (e) {
      console.error('⚠️ Parse error:', e.message);
      console.log('Raw extraction:', extraction?.extraction?.substring(0, 500));
    }
    
    console.log(`📊 Extracted ${listings.length} listings`);
    
    // Optionally fetch details for each item
    const results = [];
    for (const listing of listings.slice(0, CONFIG.maxItems)) {
      if (!listing.url) continue;
      
      console.log(`  → ${listing.title?.substring(0, 50)}...`);
      
      try {
        await page.goto(listing.url);
        await page.waitForTimeout(2000);
        
        const details = await stagehand.extract(`
          Extract from this auction detail page:
          {
            "finalPrice": number,
            "saleDate": "YYYY-MM-DD",
            "description": "brief description",
            "specs": { "key": "value" }
          }
          Return ONLY valid JSON object.
        `);
        
        let parsed = {};
        try {
          const match = details?.extraction?.match(/\{[\s\S]*\}/);
          if (match) parsed = JSON.parse(match[0]);
        } catch (e) {}
        
        results.push({
          ...listing,
          ...parsed,
          scrapedAt: new Date().toISOString(),
        });
        
      } catch (err) {
        console.log(`    ✗ Error: ${err.message}`);
        results.push({ ...listing, error: err.message });
      }
    }
    
    // Save results
    fs.writeFileSync(CONFIG.outputFile, JSON.stringify(results, null, 2));
    console.log(`\n💾 Saved ${results.length} items to ${CONFIG.outputFile}`);
    
    return results;
    
  } finally {
    await stagehand.close();
    console.log('🔒 Session closed');
  }
}

// Run
scrape()
  .then(results => {
    console.log(`\n✅ Done! Scraped ${results.length} items.`);
    process.exit(0);
  })
  .catch(err => {
    console.error('❌ Fatal error:', err);
    process.exit(1);
  });
