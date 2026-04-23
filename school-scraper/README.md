# 🏫 Google Maps School Scraper

A Playwright-powered scraper that searches Google Maps and extracts detailed school information.

## Features
- Searches Google Maps for any school-related query
- Auto-scrolls results to load more listings
- Extracts: Name, Rating, Reviews, Address, Phone, Website, Category, Coordinates
- Saves results as **JSON** and **CSV**
- Polite delays to avoid being blocked
- Configurable via CLI flags

## Setup

```bash
# Install dependencies
npm install

# Install Playwright browser
npx playwright install chromium
```

## Usage

```bash
# Basic search
node scraper.js --query "schools in Mumbai"

# Limit results
node scraper.js --query "private schools Delhi" --max 15

# Custom output file
node scraper.js --query "CBSE schools Bangalore" --max 30 --output bangalore_schools.json

# Run with visible browser (great for debugging)
node scraper.js --query "schools near me" --headed

# Search by city/area
node scraper.js --query "international schools Hyderabad"
node scraper.js --query "government schools Chennai"
node scraper.js --query "Montessori schools Pune"
```

## CLI Options

| Flag       | Default                    | Description                        |
|------------|----------------------------|------------------------------------|
| `--query`  | `"schools near me"`        | Search query for Google Maps       |
| `--max`    | `20`                       | Maximum number of schools to scrape|
| `--output` | `schools_results.json`     | Output JSON filename               |
| `--headed` | (off by default)           | Show browser window while scraping |

## Output

**JSON** (`schools_results.json`):
```json
[
  {
    "name": "Delhi Public School",
    "rating": "4.3 stars",
    "reviews": "1,234 reviews",
    "address": "123 Main Road, New Delhi",
    "phone": "+91 11 2345 6789",
    "website": "https://dpsschool.ac.in",
    "category": "School",
    "hours": "Mon–Fri: 8 AM – 3 PM",
    "lat": 28.6139,
    "lng": 77.2090,
    "mapsUrl": "https://www.google.com/maps/place/...",
    "scrapedAt": "2025-01-01T12:00:00.000Z"
  }
]
```

**CSV** (`schools_results.csv`) — auto-generated alongside JSON.

## Notes
- Google Maps may prompt CAPTCHA after many requests — use `--headed` and solve manually if needed
- The scraper uses a real Chrome user-agent to reduce detection
- Built-in random delays between requests (0.8–1.4s)
- Works best with specific location queries like "schools in [City Name]"

## Legal
This tool is for educational/research purposes. Respect Google's Terms of Service and use responsibly.
