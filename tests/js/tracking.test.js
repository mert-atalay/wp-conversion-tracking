'use strict';

const test = require( 'node:test' );
const assert = require( 'node:assert/strict' );
const { LCT, makeWindow, addConsentApi } = require( './helpers.js' );

function fieldValue( win, selector ) {
	return win.document.querySelector( selector ).value;
}

function setPendingCookie( win, pending ) {
	win.document.cookie = 'lct_pending=' + encodeURIComponent( JSON.stringify( pending ) ) + '; path=/';
}

/* Consent gating */

test( 'without consent nothing is stored, filled or pushed', () => {
	const win = makeWindow();
	const lct = LCT.create( win, {} );

	lct.init();

	assert.equal( lct.hasConsent(), false );
	assert.equal( win.document.cookie, '' );
	assert.equal( win.localStorage.length, 0 );
	assert.equal( lct.capture(), null );
	assert.equal( lct.getAttribution(), null );
	assert.equal( fieldValue( win, '#plain [name="lct_last_utm_source"]' ), '' );
	assert.equal( fieldValue( win, '#plain [name="lct_event_id"]' ), '' );
	assert.equal( win.document.querySelectorAll( '[data-lct-injected]' ).length, 0 );
	assert.equal( lct.trackLead( win.document.querySelector( '#auto' ), { formId: 1, formType: 'cf7' } ), null );
	assert.equal( win.dataLayer, undefined );
} );

test( 'a pending server cookie is not pushed without consent', () => {
	const win = makeWindow();
	setPendingCookie( win, { event_id: 'server-id-0001', form_id: '5', form_type: 'wpforms' } );

	LCT.create( win, {} ).init();

	assert.equal( win.dataLayer, undefined );
} );

test( 'the WP Consent API decides when it is present, even if the fallback says yes', () => {
	const win = makeWindow();
	addConsentApi( win, false );
	const lct = LCT.create( win, { consentFallback: true } );

	lct.init();

	assert.equal( lct.hasConsent(), false );
	assert.equal( win.document.cookie, '' );
} );

test( 'consentApi without the browser function means no consent', () => {
	const win = makeWindow();
	const lct = LCT.create( win, { consentApi: true, consentFallback: true } );

	assert.equal( lct.hasConsent(), false );
} );

test( 'consent given later on the same page stores the landing page touch', () => {
	const win = makeWindow();
	const setConsent = addConsentApi( win, false );
	const lct = LCT.create( win, {} );

	lct.init();
	assert.equal( win.document.cookie, '' );

	setConsent( true );

	const attribution = lct.getAttribution();
	assert.equal( attribution.first.utm_source, 'google' );
	assert.equal( attribution.first.gclid, 'abc123' );
	assert.equal( attribution.first.landing_page, '/landing/' );
	assert.equal( attribution.first.referrer, 'https://www.google.com/search' );
	assert.match( win.document.cookie, /lct_attr=/ );
	assert.ok( win.localStorage.getItem( 'lct_attr' ) );
	assert.equal( fieldValue( win, '#plain [name="lct_last_utm_source"]' ), 'google' );
} );

test( 'withdrawing consent deletes storage and empties the form fields', () => {
	const win = makeWindow();
	const setConsent = addConsentApi( win, true );
	const lct = LCT.create( win, {} );

	lct.init();
	assert.match( win.document.cookie, /lct_attr=/ );
	assert.ok( win.document.querySelectorAll( '[data-lct-injected]' ).length > 0 );

	setConsent( false );

	assert.equal( win.document.cookie, '' );
	assert.equal( win.localStorage.getItem( 'lct_attr' ), null );
	assert.equal( fieldValue( win, '#plain [name="lct_last_utm_source"]' ), '' );
	assert.equal( fieldValue( win, '#plain [name="lct_event_id"]' ), '' );
	assert.equal( win.document.querySelectorAll( '[data-lct-injected]' ).length, 0 );
	assert.equal( fieldValue( win, '#plain [name="email"]' ), 'person@example.com' );
} );

test( 'the lct:consent event works for sites without the WP Consent API', () => {
	const win = makeWindow();
	const lct = LCT.create( win, {} );

	lct.init();
	win.document.dispatchEvent( new win.CustomEvent( 'lct:consent', { detail: { granted: true } } ) );
	assert.equal( lct.getAttribution().last.utm_medium, 'cpc' );

	win.document.dispatchEvent( new win.CustomEvent( 'lct:consent', { detail: { granted: false } } ) );
	assert.equal( lct.getAttribution(), null );
	assert.equal( win.document.cookie, '' );
} );

/* Storage: first and last touch across page views */

test( 'first touch survives a later visit and last touch follows the new campaign', () => {
	const first = makeWindow();
	LCT.create( first, { consentFallback: true } ).init();
	const cookie = first.document.cookie;

	const second = makeWindow( {
		url: 'https://example.com/offer/?utm_source=newsletter&utm_medium=email',
		referrer: '',
	} );
	second.document.cookie = cookie + '; path=/';
	const lct = LCT.create( second, { consentFallback: true } );
	lct.init();

	const attribution = lct.getAttribution();
	assert.equal( attribution.first.utm_source, 'google' );
	assert.equal( attribution.first.gclid, 'abc123' );
	assert.equal( attribution.last.utm_source, 'newsletter' );
	assert.equal( attribution.last.gclid, undefined );
	assert.equal( attribution.last.landing_page, '/offer/' );
} );

test( 'localStorage is used when the cookie is gone', () => {
	const first = makeWindow();
	LCT.create( first, { consentFallback: true } ).init();
	const saved = first.localStorage.getItem( 'lct_attr' );

	const second = makeWindow( { url: 'https://example.com/contact/', referrer: 'https://example.com/' } );
	second.localStorage.setItem( 'lct_attr', saved );
	const lct = LCT.create( second, { consentFallback: true } );
	lct.init();

	assert.equal( lct.getAttribution().first.utm_source, 'google' );
	assert.equal( lct.getAttribution().last.utm_source, 'google' );
} );

test( 'an expired record is ignored and the lifetime follows cookieDays', () => {
	const win = makeWindow( { url: 'https://example.com/', referrer: '' } );
	const expired = { first: { utm_source: 'old', ts: 1 }, last: { utm_source: 'old', ts: 1 }, exp: Date.now() - 1000 };
	win.localStorage.setItem( 'lct_attr', JSON.stringify( expired ) );

	const lct = LCT.create( win, { consentFallback: true, cookieDays: 30 } );
	lct.init();

	assert.equal( lct.getAttribution().first.utm_source, undefined );

	const record = JSON.parse( win.localStorage.getItem( 'lct_attr' ) );
	const days = ( record.exp - Date.now() ) / 86400000;
	assert.ok( days > 29.9 && days <= 30 );
} );

/* Hidden fields */

test( 'fields are filled by name, by data-lct and by a class on a wrapper', () => {
	const win = makeWindow();
	LCT.create( win, { consentFallback: true } ).init();

	assert.equal( fieldValue( win, '#plain [name="lct_last_utm_source"]' ), 'google' );
	assert.equal( fieldValue( win, '#plain [data-lct="first_gclid"]' ), 'abc123' );
	assert.equal( fieldValue( win, '#plain .lct-last_utm_campaign input' ), 'spring' );
	assert.ok( LCT.isValidEventId( fieldValue( win, '#plain [name="lct_event_id"]' ) ) );
} );

test( 'a form that is not in the selector gets no injected fields', () => {
	const win = makeWindow();
	LCT.create( win, { consentFallback: true } ).init();

	assert.equal( win.document.querySelectorAll( '#plain [data-lct-injected]' ).length, 0 );
	assert.equal( fieldValue( win, '#plain [name="email"]' ), 'person@example.com' );
} );

test( 'a form in the selector gets hidden fields for known values and an event id', () => {
	const win = makeWindow();
	LCT.create( win, { consentFallback: true } ).init();
	const form = win.document.querySelector( '#auto' );

	assert.equal( fieldValue( win, '#auto [name="lct_first_utm_source"]' ), 'google' );
	assert.equal( fieldValue( win, '#auto [name="lct_last_gclid"]' ), 'abc123' );
	assert.equal( fieldValue( win, '#auto [name="lct_last_landing_page"]' ), '/landing/' );
	assert.equal( form.querySelector( '[name="lct_last_fbclid"]' ), null );
	assert.equal( form.querySelector( '[name="lct_event_id"]' ).type, 'hidden' );
	assert.equal( fieldValue( win, '#auto [name="lct_event_id"]' ), form.getAttribute( 'data-lct-event-id' ) );
} );

test( 'filling twice does not duplicate injected fields', () => {
	const win = makeWindow();
	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();
	lct.fillForms();

	assert.equal( win.document.querySelectorAll( '#auto [name="lct_event_id"]' ).length, 1 );
	assert.equal( win.document.querySelectorAll( '#auto [name="lct_first_utm_source"]' ).length, 1 );
} );

test( 'a form added after page load is filled when it is submitted', () => {
	const win = makeWindow();
	LCT.create( win, { consentFallback: true } ).init();

	const form = win.document.createElement( 'form' );
	form.setAttribute( 'data-lct-form', '' );
	win.document.body.appendChild( form );
	form.dispatchEvent( new win.Event( 'submit', { bubbles: true, cancelable: true } ) );

	assert.equal( form.querySelector( '[name="lct_last_utm_source"]' ).value, 'google' );
} );

/* Conversion event */

test( 'trackLead pushes one generate_lead event with the event id of the form', () => {
	const win = makeWindow();
	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	const form = win.document.querySelector( '#auto' );
	const submittedId = form.querySelector( '[name="lct_event_id"]' ).value;
	const evt = lct.trackLead( form, { formId: 42, formType: 'cf7' } );

	assert.equal( win.dataLayer.length, 1 );
	assert.deepEqual( win.dataLayer[ 0 ], evt );
	assert.equal( evt.event, 'generate_lead' );
	assert.equal( evt.event_id, submittedId );
	assert.equal( evt.form_id, '42' );
	assert.equal( evt.form_type, 'cf7' );
	assert.equal( evt.attribution.first.utm_source, 'google' );
	assert.equal( evt.attribution.last.gclid, 'abc123' );
	assert.deepEqual( Object.keys( evt ).sort(), [ 'attribution', 'event', 'event_id', 'form_id', 'form_type' ] );
} );

test( 'the dataLayer event contains no form values', () => {
	const win = makeWindow();
	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	lct.trackLead( win.document.querySelector( '#plain' ), { formId: 'plain', formType: 'custom' } );

	const json = JSON.stringify( win.dataLayer );
	assert.ok( ! json.includes( 'person@example.com' ) );
	assert.ok( ! json.includes( 'private' ) );
	assert.ok( ! json.includes( 'secret' ) );
} );

test( 'the form gets a new event id after a lead, and the same id is never pushed twice', () => {
	const win = makeWindow();
	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	const form = win.document.querySelector( '#auto' );
	const firstId = form.querySelector( '[name="lct_event_id"]' ).value;

	assert.ok( lct.trackLead( form, { formId: 42, formType: 'cf7', eventId: firstId } ) );
	assert.equal( lct.trackLead( form, { formId: 42, formType: 'cf7', eventId: firstId } ), null );
	assert.equal( win.dataLayer.length, 1 );

	const secondId = form.querySelector( '[name="lct_event_id"]' ).value;
	assert.notEqual( secondId, firstId );
	assert.equal( lct.trackLead( form, { formId: 42, formType: 'cf7' } ).event_id, secondId );
	assert.equal( win.dataLayer.length, 2 );
} );

test( 'the Contact Form 7 wpcf7mailsent event triggers the push with the submitted id', () => {
	const win = makeWindow();
	LCT.create( win, { consentFallback: true } ).init();

	const form = win.document.querySelector( '#auto' );
	const submittedId = form.querySelector( '[name="lct_event_id"]' ).value;

	form.dispatchEvent(
		new win.CustomEvent( 'wpcf7mailsent', {
			bubbles: true,
			detail: {
				contactFormId: 123,
				inputs: [
					{ name: 'your-email', value: 'person@example.com' },
					{ name: 'lct_event_id', value: submittedId },
				],
			},
		} )
	);

	assert.equal( win.dataLayer.length, 1 );
	assert.equal( win.dataLayer[ 0 ].event_id, submittedId );
	assert.equal( win.dataLayer[ 0 ].form_id, '123' );
	assert.equal( win.dataLayer[ 0 ].form_type, 'cf7' );
	assert.ok( ! JSON.stringify( win.dataLayer ).includes( 'person@example.com' ) );
} );

test( 'the WPForms jQuery event triggers the push when jQuery is on the page', () => {
	const win = makeWindow( { html: '<form id="wpforms-form-9" class="wpforms-form" data-formid="9"></form>' } );
	const handlers = {};
	win.jQuery = () => ( { on: ( name, handler ) => ( handlers[ name ] = handler ) } );

	LCT.create( win, { consentFallback: true } ).init();
	const form = win.document.querySelector( 'form' );
	const submittedId = form.querySelector( '[name="lct_event_id"]' ).value;

	handlers.wpformsAjaxSubmitSuccess( { target: form } );

	assert.equal( win.dataLayer.length, 1 );
	assert.equal( win.dataLayer[ 0 ].event_id, submittedId );
	assert.equal( win.dataLayer[ 0 ].form_id, '9' );
	assert.equal( win.dataLayer[ 0 ].form_type, 'wpforms' );
} );

test( 'a pending server cookie is pushed once on page load and then removed', () => {
	const win = makeWindow( { url: 'https://example.com/thank-you/', referrer: 'https://example.com/contact/' } );
	setPendingCookie( win, { event_id: 'server-id-0001', form_id: '5', form_type: 'wpforms' } );

	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	assert.equal( win.dataLayer.length, 1 );
	assert.equal( win.dataLayer[ 0 ].event_id, 'server-id-0001' );
	assert.equal( win.dataLayer[ 0 ].form_id, '5' );
	assert.equal( win.dataLayer[ 0 ].form_type, 'wpforms' );
	assert.ok( ! win.document.cookie.includes( 'lct_pending' ) );
	assert.equal( lct.flushPending(), null );
	assert.equal( win.dataLayer.length, 1 );
} );

test( 'the server id wins over the form id when both exist for the same form', () => {
	const win = makeWindow();
	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();
	setPendingCookie( win, { event_id: 'server-id-0002', form_id: '42', form_type: 'cf7' } );

	const evt = lct.trackLead( win.document.querySelector( '#auto' ), { formId: 42, formType: 'cf7' } );

	assert.equal( evt.event_id, 'server-id-0002' );
	assert.ok( ! win.document.cookie.includes( 'lct_pending' ) );
} );

test( 'a pending cookie with an invalid event id is ignored', () => {
	const win = makeWindow();
	setPendingCookie( win, { event_id: '<bad>', form_id: '5', form_type: 'wpforms' } );

	LCT.create( win, { consentFallback: true } ).init();

	assert.equal( win.dataLayer, undefined );
} );

test( 'a lct:lead DOM event is dispatched with the same payload', () => {
	const win = makeWindow();
	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	let received = null;
	win.document.addEventListener( 'lct:lead', ( event ) => ( received = event.detail ) );
	const evt = lct.trackLead( null, { formId: 'x', formType: 'custom' } );

	assert.deepEqual( received, evt );
} );

/* ChatGPT Ads click reference (oppref) */

// A synthetic 240-character value. It is not shaped after any real oppref.
const OPPREF = 'test-oppref-' + '0123456789'.repeat( 22 ) + 'abcde_==';
const OPPREF_URL = 'https://example.com/book/?utm_source=chatgpt&oppref=' + OPPREF;
const OPPREF_HTML = `
	<form id="plain"><input type="hidden" name="lct_last_oppref"><input type="hidden" data-lct="first_oppref"></form>
	<form id="auto" class="wpcf7-form"><input type="text" name="your-name"></form>
`;

function oppWindow( options = {} ) {
	return makeWindow( { url: OPPREF_URL, referrer: 'https://chatgpt.com/', html: OPPREF_HTML, ...options } );
}

test( 'oppref: without consent it is not stored, filled or pushed', () => {
	const win = oppWindow();
	const lct = LCT.create( win, {} );

	lct.init();

	assert.equal( win.document.cookie, '' );
	assert.equal( win.localStorage.length, 0 );
	assert.equal( lct.getAttribution(), null );
	assert.equal( fieldValue( win, '#plain [name="lct_last_oppref"]' ), '' );
	assert.equal( fieldValue( win, '#plain [data-lct="first_oppref"]' ), '' );
	assert.equal( win.document.querySelectorAll( '[data-lct-injected]' ).length, 0 );
	assert.equal( lct.trackLead( win.document.querySelector( '#auto' ), { formId: 1, formType: 'cf7' } ), null );
	assert.equal( win.dataLayer, undefined );
} );

test( 'oppref: a denial from the WP Consent API wins over the fallback', () => {
	const win = oppWindow();
	addConsentApi( win, false );
	const lct = LCT.create( win, { consentFallback: true } );

	lct.init();

	assert.equal( lct.hasConsent(), false );
	assert.equal( win.document.cookie, '' );
	assert.equal( win.localStorage.length, 0 );
	assert.equal( fieldValue( win, '#plain [name="lct_last_oppref"]' ), '' );
} );

test( 'oppref: withdrawing consent deletes it from storage and from the form fields', () => {
	const win = oppWindow();
	const setConsent = addConsentApi( win, true );
	const lct = LCT.create( win, {} );

	lct.init();
	assert.equal( fieldValue( win, '#plain [name="lct_last_oppref"]' ), OPPREF );
	assert.equal( fieldValue( win, '#auto [name="lct_last_oppref"]' ), OPPREF );

	setConsent( false );

	assert.equal( win.document.cookie, '' );
	assert.equal( win.localStorage.getItem( 'lct_attr' ), null );
	assert.equal( fieldValue( win, '#plain [name="lct_last_oppref"]' ), '' );
	assert.equal( fieldValue( win, '#plain [data-lct="first_oppref"]' ), '' );
	assert.equal( win.document.querySelector( '#auto [name="lct_last_oppref"]' ), null );
	assert.equal( lct.getAttribution(), null );
	assert.ok( ! JSON.stringify( win.localStorage ).includes( OPPREF ) );
} );

test( 'oppref: a long value survives the cookie and localStorage and reaches the fields and the event uncut', () => {
	const win = oppWindow();
	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	const cookieRecord = JSON.parse( decodeURIComponent( win.document.cookie.replace( /^lct_attr=/, '' ) ) );
	const localRecord = JSON.parse( win.localStorage.getItem( 'lct_attr' ) );

	assert.equal( cookieRecord.first.oppref, OPPREF );
	assert.equal( localRecord.last.oppref, OPPREF );
	assert.equal( fieldValue( win, '#plain [name="lct_last_oppref"]' ), OPPREF );
	assert.equal( fieldValue( win, '#plain [data-lct="first_oppref"]' ), OPPREF );
	assert.equal( fieldValue( win, '#auto [name="lct_first_oppref"]' ), OPPREF );
	assert.equal( fieldValue( win, '#auto [name="lct_last_utm_source"]' ), 'chatgpt' );

	const evt = lct.trackLead( win.document.querySelector( '#auto' ), { formId: 7, formType: 'cf7' } );

	assert.equal( evt.attribution.first.oppref, OPPREF );
	assert.equal( evt.attribution.last.oppref, OPPREF );
} );

test( 'oppref: a later ChatGPT Ads visit becomes last touch and the first touch keeps its gclid', () => {
	const first = makeWindow();
	LCT.create( first, { consentFallback: true } ).init();
	const cookie = first.document.cookie;

	const second = makeWindow( { url: 'https://example.com/book/?oppref=' + OPPREF, referrer: '', html: OPPREF_HTML } );
	second.document.cookie = cookie + '; path=/';
	const lct = LCT.create( second, { consentFallback: true } );
	lct.init();

	const attribution = lct.getAttribution();
	assert.equal( attribution.first.gclid, 'abc123' );
	assert.equal( attribution.first.oppref, undefined );
	assert.equal( attribution.last.oppref, OPPREF );
	assert.equal( attribution.last.gclid, undefined );
	assert.equal( attribution.last.landing_page, '/book/' );
	assert.equal( fieldValue( second, '#plain [name="lct_last_oppref"]' ), OPPREF );
	assert.equal( fieldValue( second, '#plain [data-lct="first_oppref"]' ), '' );
} );

test( 'oppref: a direct return visit keeps oppref in first and last touch', () => {
	const first = oppWindow();
	LCT.create( first, { consentFallback: true } ).init();
	const saved = first.localStorage.getItem( 'lct_attr' );

	const second = makeWindow( { url: 'https://example.com/contact/', referrer: '', html: OPPREF_HTML } );
	second.localStorage.setItem( 'lct_attr', saved );
	const lct = LCT.create( second, { consentFallback: true } );
	lct.init();

	assert.equal( lct.getAttribution().first.oppref, OPPREF );
	assert.equal( lct.getAttribution().last.oppref, OPPREF );
	assert.equal( lct.getAttribution().last.landing_page, '/book/' );
} );

test( 'oppref: an unknown parameter on the landing page is still dropped from storage and fields', () => {
	const win = oppWindow( { url: OPPREF_URL + '&unknown=demo_D' } );
	LCT.create( win, { consentFallback: true } ).init();

	assert.ok( ! win.localStorage.getItem( 'lct_attr' ).includes( 'demo_D' ) );
	assert.ok( ! decodeURIComponent( win.document.cookie ).includes( 'demo_D' ) );
	assert.equal( win.document.querySelector( '#auto [name="lct_last_unknown"]' ), null );
	assert.equal( fieldValue( win, '#auto [name="lct_last_oppref"]' ), OPPREF );
} );

/* Storage: cookie budget and stale copies */

const FAR_FUTURE = 4102444800000;

function readCookieRecord( win ) {
	const match = win.document.cookie.match( /(?:^|; )lct_attr=([^;]*)/ );

	return match ? JSON.parse( decodeURIComponent( match[ 1 ] ) ) : null;
}

function setCookieRecord( win, record ) {
	win.document.cookie = 'lct_attr=' + encodeURIComponent( JSON.stringify( record ) ) + '; path=/';
}

/** Makes localStorage throw on every access, like a blocked or sandboxed store. */
function blockLocalStorage( win ) {
	Object.defineProperty( win, 'localStorage', {
		configurable: true,
		get() {
			throw new win.DOMException( 'The operation is insecure.', 'SecurityError' );
		},
	} );
}

/** Makes the browser ignore writes of lct_attr. With alsoExpiry, deletions are ignored too. */
function rejectCookieWrites( win, alsoExpiry ) {
	const desc = Object.getOwnPropertyDescriptor( win.Document.prototype, 'cookie' );

	Object.defineProperty( win.document, 'cookie', {
		configurable: true,
		get() {
			return desc.get.call( this );
		},
		set( value ) {
			if ( /^lct_attr=/.test( value ) && ( alsoExpiry || ! /max-age=0/.test( value ) ) ) {
				return;
			}
			desc.set.call( this, value );
		},
	} );
}

/** The second visit of the review's regression: about 3,950 encoded bytes, too large for the cookie. */
const LARGE_QUERY = new URLSearchParams( {
	utm_source: 'new',
	utm_medium: 'cpc',
	utm_campaign: 'é'.repeat( 170 ),
	utm_content: 'é'.repeat( 170 ),
	utm_term: 'é'.repeat( 170 ),
	oppref: 'B'.repeat( 500 ),
} ).toString();

/** Too large for the cookie even when reduced: about 4,300 encoded bytes of keys that are never dropped. */
const HUGE_QUERY = new URLSearchParams( {
	utm_source: 'é'.repeat( 200 ),
	utm_medium: 'é'.repeat( 200 ),
	gclid: 'G'.repeat( 200 ),
	gbraid: 'R'.repeat( 200 ),
	wbraid: 'W'.repeat( 200 ),
	fbclid: 'F'.repeat( 200 ),
	msclkid: 'M'.repeat( 200 ),
	oppref: 'B'.repeat( 500 ),
} ).toString();

function oldVisit() {
	const win = makeWindow( { url: 'https://example.com/?utm_source=old', referrer: '' } );
	LCT.create( win, { consentFallback: true } ).init();

	return { cookie: win.document.cookie, local: win.localStorage.getItem( 'lct_attr' ) };
}

function assertLastSource( win, lct, source ) {
	const form = win.document.querySelector( '#auto' );

	assert.equal( lct.getAttribution().last.utm_source, source, 'getter' );
	assert.equal( form.querySelector( '[name="lct_last_utm_source"]' ).value, source, 'hidden field' );
	assert.equal( lct.trackLead( form, { formId: 1, formType: 'cf7' } ).attribution.last.utm_source, source, 'event' );
}

test( 'storage: a record too large for the cookie still reports the new last touch everywhere', () => {
	const old = oldVisit();
	const win = makeWindow( { url: 'https://example.com/?' + LARGE_QUERY, referrer: '' } );
	win.document.cookie = old.cookie + '; path=/';
	win.localStorage.setItem( 'lct_attr', old.local );

	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	assertLastSource( win, lct, 'new' );

	const cookie = readCookieRecord( win );
	assert.ok( encodeURIComponent( JSON.stringify( cookie ) ).length <= LCT.MAX_COOKIE_BYTES );
	assert.equal( cookie.last.utm_source, 'new' );
	assert.equal( cookie.last.oppref, 'B'.repeat( 500 ), 'click id kept whole' );
	assert.equal( cookie.last.utm_term, undefined, 'utm_term dropped first' );
	assert.equal( cookie.last.utm_content, 'é'.repeat( 170 ), 'nothing else dropped once it fits' );
	assert.equal( lct.getAttribution().last.utm_term, 'é'.repeat( 170 ), 'localStorage keeps the full record' );
} );

test( 'storage: reduceForCookie drops whole keys in the documented order and never cuts a value', () => {
	const long = 'x'.repeat( 150 );
	const touch = () => ( {
		utm_source: 's',
		utm_medium: 'm',
		utm_campaign: long,
		utm_term: long,
		utm_content: long,
		gclid: 'G'.repeat( 200 ),
		oppref: 'O'.repeat( 500 ),
		landing_page: '/' + long,
		referrer: 'https://a.example/' + long,
		ts: 5,
	} );
	const record = { first: touch(), last: touch(), exp: FAR_FUTURE };
	const bytes = ( r ) => encodeURIComponent( JSON.stringify( r ) ).length;
	const without = ( drops ) => {
		const out = { first: touch(), last: touch(), exp: FAR_FUTURE };
		drops.forEach( ( [ t, key ] ) => delete out[ t ][ key ] );
		return out;
	};

	assert.deepEqual( LCT.COOKIE_DROP_ORDER, [ 'utm_term', 'utm_content', 'referrer', 'landing_page', 'utm_campaign' ] );
	assert.deepEqual( LCT.reduceForCookie( record, bytes( record ) ), record, 'fits as is' );

	// utm_term, utm_content and referrer from both touches, then landing_page from the first touch.
	const steps = [
		[ 'first', 'utm_term' ], [ 'last', 'utm_term' ],
		[ 'first', 'utm_content' ], [ 'last', 'utm_content' ],
		[ 'first', 'referrer' ], [ 'last', 'referrer' ],
		[ 'first', 'landing_page' ],
	];
	const expected = without( steps );
	assert.deepEqual( LCT.reduceForCookie( record, bytes( expected ) ), expected );

	// One byte less also drops landing_page from the last touch.
	const next = without( steps.concat( [ [ 'last', 'landing_page' ] ] ) );
	assert.deepEqual( LCT.reduceForCookie( record, bytes( expected ) - 1 ), next );
	assert.equal( next.last.oppref, 'O'.repeat( 500 ) );

	// Click ids, utm_source, utm_medium and ts are never dropped.
	const floor = without( LCT.COOKIE_DROP_ORDER.flatMap( ( key ) => [ [ 'first', key ], [ 'last', key ] ] ) );
	assert.deepEqual( LCT.reduceForCookie( record, bytes( floor ) ), floor );
	assert.equal( LCT.reduceForCookie( record, bytes( floor ) - 1 ), null );
} );

test( 'storage: a record that does not fit even when reduced expires the old cookie', () => {
	const old = oldVisit();
	const huge = HUGE_QUERY;
	const win = makeWindow( { url: 'https://example.com/?' + huge, referrer: '' } );
	win.document.cookie = old.cookie + '; path=/';
	win.localStorage.setItem( 'lct_attr', old.local );

	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	assert.equal( readCookieRecord( win ), null );
	assert.equal( lct.getAttribution().last.utm_source, 'é'.repeat( 200 ) );
} );

test( 'storage: the copy with the newer last touch wins, whichever store holds it', () => {
	const older = { first: { utm_source: 'first', ts: 1000 }, last: { utm_source: 'older', ts: 1000 }, exp: FAR_FUTURE };
	const newer = { first: { utm_source: 'first', ts: 1000 }, last: { utm_source: 'newer', ts: 2000 }, exp: FAR_FUTURE };

	const cookieNewer = makeWindow( { url: 'https://example.com/contact/', referrer: 'https://example.com/' } );
	setCookieRecord( cookieNewer, newer );
	cookieNewer.localStorage.setItem( 'lct_attr', JSON.stringify( older ) );
	const a = LCT.create( cookieNewer, { consentFallback: true } );
	a.init();
	assertLastSource( cookieNewer, a, 'newer' );
	assert.equal( JSON.parse( cookieNewer.localStorage.getItem( 'lct_attr' ) ).last.utm_source, 'newer', 'stale copy replaced' );

	const localNewer = makeWindow( { url: 'https://example.com/contact/', referrer: 'https://example.com/' } );
	setCookieRecord( localNewer, older );
	localNewer.localStorage.setItem( 'lct_attr', JSON.stringify( newer ) );
	const b = LCT.create( localNewer, { consentFallback: true } );
	b.init();
	assertLastSource( localNewer, b, 'newer' );
	assert.equal( readCookieRecord( localNewer ).last.utm_source, 'newer', 'stale copy replaced' );
} );

test( 'storage: on a tie the fuller localStorage copy wins over the reduced cookie', () => {
	const full = { first: { utm_source: 's', ts: 1000 }, last: { utm_source: 's', utm_term: 'kw', ts: 1000 }, exp: FAR_FUTURE };
	const reduced = { first: { utm_source: 's', ts: 1000 }, last: { utm_source: 's', ts: 1000 }, exp: FAR_FUTURE };
	const win = makeWindow( { url: 'https://example.com/contact/', referrer: '' } );
	setCookieRecord( win, reduced );
	win.localStorage.setItem( 'lct_attr', JSON.stringify( full ) );

	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	assert.equal( lct.getAttribution().last.utm_term, 'kw' );
} );

test( 'storage: a direct return visit keeps the last touch, also when only a reduced cookie is left', () => {
	const first = makeWindow( { url: 'https://example.com/?' + LARGE_QUERY, referrer: '' } );
	blockLocalStorage( first );
	LCT.create( first, { consentFallback: true } ).init();

	const second = makeWindow( { url: 'https://example.com/contact/', referrer: '' } );
	blockLocalStorage( second );
	second.document.cookie = first.document.cookie + '; path=/';
	const lct = LCT.create( second, { consentFallback: true } );
	lct.init();

	assertLastSource( second, lct, 'new' );
	assert.equal( lct.getAttribution().last.oppref, 'B'.repeat( 500 ) );
	assert.equal( lct.getAttribution().last.utm_term, undefined, 'detail lost in cookie-only mode' );
} );

test( 'storage: cookie-only mode never falls back to the older campaign', () => {
	const old = oldVisit();
	const huge = HUGE_QUERY;
	const win = makeWindow( { url: 'https://example.com/?' + huge, referrer: '' } );
	blockLocalStorage( win );
	win.document.cookie = old.cookie + '; path=/';

	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	// The record fits nowhere. This page still reports it; the old cookie is gone.
	assert.equal( lct.getAttribution().last.utm_source, 'é'.repeat( 200 ) );
	assert.equal( readCookieRecord( win ), null );

	const next = makeWindow( { url: 'https://example.com/contact/', referrer: '' } );
	blockLocalStorage( next );
	next.document.cookie = win.document.cookie ? win.document.cookie + '; path=/' : '';
	const later = LCT.create( next, { consentFallback: true } );
	later.init();

	assert.notEqual( later.getAttribution().last.utm_source, 'old' );
} );

test( 'storage: a cookie write the browser rejects expires the old cookie', () => {
	const old = oldVisit();
	const win = makeWindow( { url: 'https://example.com/?utm_source=new', referrer: '' } );
	win.document.cookie = old.cookie + '; path=/';
	win.localStorage.setItem( 'lct_attr', old.local );
	rejectCookieWrites( win, false );

	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	assert.equal( readCookieRecord( win ), null );
	assertLastSource( win, lct, 'new' );
} );

test( 'storage: an old cookie that cannot be removed is outranked by the newer record', () => {
	const old = {
		first: { utm_source: 'old', ts: 1000 },
		last: { utm_source: 'old', ts: 1000 },
		exp: FAR_FUTURE,
	};
	const win = makeWindow( { url: 'https://example.com/?utm_source=new', referrer: '' } );
	setCookieRecord( win, old );
	win.localStorage.setItem( 'lct_attr', JSON.stringify( old ) );
	rejectCookieWrites( win, true );

	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	assert.equal( readCookieRecord( win ).last.utm_source, 'old', 'the browser kept it' );
	assertLastSource( win, lct, 'new' );
} );

test( 'storage: with localStorage blocked and the cookie rejected, this page still reports the new touch', () => {
	const old = { first: { utm_source: 'old', ts: 1000 }, last: { utm_source: 'old', ts: 1000 }, exp: FAR_FUTURE };
	const win = makeWindow( { url: 'https://example.com/?utm_source=new', referrer: '' } );
	setCookieRecord( win, old );
	blockLocalStorage( win );
	rejectCookieWrites( win, true );

	const lct = LCT.create( win, { consentFallback: true } );
	lct.init();

	assertLastSource( win, lct, 'new' );
} );

test( 'storage: withdrawing consent clears the cookie, localStorage and the page record', () => {
	const win = makeWindow( { url: 'https://example.com/?' + LARGE_QUERY, referrer: '' } );
	const setConsent = addConsentApi( win, true );
	const lct = LCT.create( win, {} );

	lct.init();
	assert.ok( readCookieRecord( win ) );
	assert.ok( win.localStorage.getItem( 'lct_attr' ) );

	setConsent( false );

	assert.equal( readCookieRecord( win ), null );
	assert.equal( win.localStorage.getItem( 'lct_attr' ), null );
	assert.equal( lct.getAttribution(), null );
	assert.equal( win.document.querySelector( '#auto [name="lct_last_oppref"]' ), null );
} );

test( 'storage: withdrawing consent in cookie-only mode clears the cookie', () => {
	const win = makeWindow( { url: 'https://example.com/?utm_source=new&oppref=test-ref', referrer: '' } );
	blockLocalStorage( win );
	const setConsent = addConsentApi( win, true );
	const lct = LCT.create( win, {} );

	lct.init();
	assert.equal( readCookieRecord( win ).last.oppref, 'test-ref' );

	setConsent( false );

	assert.equal( readCookieRecord( win ), null );
	assert.equal( lct.getAttribution(), null );
} );
