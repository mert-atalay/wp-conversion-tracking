=== Lead Conversion Tracking ===
Contributors: mert-atalay
Tags: conversion tracking, utm, attribution, datalayer, consent
Requires at least: 6.3
Requires PHP: 8.1
Stable tag: 0.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Attaches campaign attribution to form leads and sends one de-duplicated generate_lead event. Example plugin.

== Description ==

This is an example and reference implementation. It is not in the WordPress.org plugin directory.

After the visitor gives marketing consent, the plugin:

* stores first-touch and last-touch UTM parameters and click ids (gclid, gbraid, wbraid, fbclid, msclkid and the ChatGPT Ads click reference oppref) in a first-party cookie,
* fills hidden form fields with that data and with an event id,
* pushes a `generate_lead` event to `window.dataLayer` after a successful submission,
* optionally posts the same event, with the same event id, to an HTTPS endpoint.

It includes adapters for Contact Form 7 and WPForms and hooks for other form plugins. See README.md for the event shapes, the hooks and the known limits.

== Installation ==

1. Copy the plugin folder to `wp-content/plugins/lead-conversion-tracking`.
2. Activate "Lead Conversion Tracking" on the Plugins screen.
3. Open Settings > Lead Conversion Tracking.

== Changelog ==

= Unreleased =
* Added the ChatGPT Ads click reference `oppref` as a click id. It is stored in the first and last touch, filled into the hidden fields `lct_first_oppref` and `lct_last_oppref`, and included in the dataLayer event and in the attribution of the server payload. It follows the same consent rules as the other click ids. OpenAI publishes no maximum length. This plugin accepts up to 500 characters.
* Changed: malformed or over-limit click ids are now dropped instead of cut. This applies to gclid, gbraid, wbraid, fbclid, msclkid and oppref. A click id is kept only as received: 1 to 200 characters (500 for oppref) of printable ASCII without % < > \ " '. Before, such values were trimmed, cleaned and cut at 200 characters. UTM values, the landing page and the referrer are still cleaned and cut at 200.
* Fixed: when the attribution record was too large for the cookie, an older cookie could stay behind and report the previous campaign as the last touch, in the browser and in the server cookie fallback. The cookie now gets a reduced copy without utm_term, utm_content, referrer, landing_page or utm_campaign, or is deleted. When the cookie and localStorage disagree, the copy with the newer last touch wins.

= 0.1.0 =
* First version.
