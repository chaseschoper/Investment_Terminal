# MrktRally holiday theme

The Christmas presentation is reversible and does not overwrite the standard MrktRally artwork.

## Switch the theme

Both frontends use the standard logo and styling by default. To enable the holiday theme, set this build variable and redeploy:

```bash
VITE_HOLIDAY_THEME=true
```

To restore the standard site, remove the variable or set it to `false`, then redeploy.

## Seasonal assets

- Website logo: `frontend/public/holiday/mrktrally-christmas-logo.png`
- Alternate frontend logo: `The frontend/public/holiday/mrktrally-christmas-logo.png`
- X profile image: `holiday-assets/mrktrally-christmas-logo-x.png`
- X banner: `holiday-assets/mrktrally-christmas-x-banner-1500x500.png`
- Full-resolution source images remain in `holiday-assets/`.

The original `/mrktrally-icon.png` and existing social assets remain unchanged.
