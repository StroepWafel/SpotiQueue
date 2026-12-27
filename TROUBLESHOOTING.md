# Troubleshooting Guide

## Search Not Working

### "Failed to search tracks" Error

**Possible Causes:**

1. **Missing or Invalid Spotify Credentials**
   - Check the Client ID and Client Secret in **Account > Settings > Spotify**

2. **Invalid Refresh Token**
   - Reconnect Spotify in the queue admin's **Spotify** tab

3. **Server Not Running**
   - Make sure the backend server is running
   - Check console for error messages

**How to Debug:**
1. Check server console logs for detailed error messages
2. Verify the credentials saved in account settings
3. Test Spotify API credentials manually:
   ```bash
   curl -X POST "https://accounts.spotify.com/api/token" \
     -H "Content-Type: application/x-www-form-urlencoded" \
     -d "grant_type=client_credentials&client_id=YOUR_CLIENT_ID&client_secret=YOUR_CLIENT_SECRET"
   ```

## URL Format Issues

### What URL Format to Use

The app accepts these Spotify URL formats:

1. **Web URL:**
   ```
   https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC
   ```

2. **Spotify URI:**
   ```
   spotify:track:4uLU6hMCjMI75M1A2tKUQC
   ```

3. **Short URL (also works):**
   ```
   https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=...
   ```

**How to Get a Track URL:**
1. Open Spotify (web or app)
2. Right-click on a track
3. Select "Share" → "Copy link" or "Copy Spotify URI"
4. Paste into the URL input field

**Common Issues:**
- Album URLs won't work (only track URLs)
- Playlist URLs won't work (only track URLs)
- Track URLs from web player work
- Track URIs from mobile app work

## Authentication Errors

### "Spotify authentication failed"

**Check:**
1. The Spotify redirect URI in the Developer Dashboard matches the one in **Account > Settings > Spotify**
2. The Client ID and Client Secret are correct
3. `PUBLIC_ORIGIN` matches the address you use
4. The queue is connected in its admin **Spotify** tab

### Spotify redirects to 127.0.0.1

Spotify only accepts HTTPS redirect URIs, or HTTP on `127.0.0.1`. When `PUBLIC_ORIGIN` uses plain HTTP, SpotiQueue swaps the host for `127.0.0.1`. Serve SpotiQueue over HTTPS with a domain or tunnel and set `PUBLIC_ORIGIN` to that address. On a LAN you can also paste the `127.0.0.1` address Spotify opened into the queue admin's **Spotify** tab.

## Queue Not Working

### "No active Spotify device found"

**Solution:**
1. Open Spotify on any device (phone, computer, web player)
2. **Start playing a song** (don't just have it paused)
3. Keep Spotify open and playing
4. Try queueing again

### "This device is blocked"

**Solution:**
1. Go to admin panel
2. Find your device in the Devices list
3. Click "Unblock"

### "Please wait before queueing another song!"

**Solution:**
- Wait for the cooldown period to expire (default: 5 minutes)
- Or go to admin panel and reset cooldown for your device

## Admin Panel Issues

### Can't Access Admin Panel

- URL: `{origin}/{slug}/admin`
- Sign in with the admin account created at `/account/`

**If password doesn't work:**
- Check server logs for authentication errors
- Use Forgot password on `/account/login`

## General Debugging Tips

1. **Check Server Logs:**
   - Look at the terminal where `npm run dev` is running
   - Error messages will show what's wrong

2. **Check Browser Console:**
   - Open browser DevTools (F12)
   - Look at Console tab for errors
   - Check Network tab for failed API calls

3. **Verify Environment Variables:**
   ```bash
   # Windows PowerShell
   Get-Content .env
   
   # Linux/Mac
   cat .env
   ```

4. **Test API Endpoints:**
   ```bash
   # Test search (replace with your server URL)
   curl -X POST http://localhost:3000/{slug}/api/queue/search \
     -H "Content-Type: application/json" \
     -d '{"query":"test"}'
   ```

## Still Having Issues?

1. Check the main README.md for setup instructions
2. Verify all prerequisites are installed
3. Make sure Spotify Premium account is active
4. Check that port 3000 is not in use by another app

