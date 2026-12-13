'use strict';

const test = require( 'node:test' );
const assert = require( 'node:assert/strict' );
const { LCT } = require( './helpers.js' );

const NOW = 1790000000000;

test( 'parseTouch reads UTM parameters and click ids', () => {
	const touch = LCT.parseTouch(
		'https://example.com/pricing/?utm_source=google&utm_medium=cpc&utm_campaign=spring&utm_term=crm&utm_content=ad1' +
			'&gclid=g1&gbraid=gb1&wbraid=wb1&fbclid=fb1&msclkid=ms1',
		'',
		NOW
	);

	assert.deepEqual( touch, {
		utm_source: 'google',
		utm_medium: 'cpc',
		utm_campaign: 'spring',
		utm_term: 'crm',
		utm_content: 'ad1',
		gclid: 'g1',
		gbraid: 'gb1',
		wbraid: 'wb1',
		fbclid: 'fb1',
		msclkid: 'ms1',
		landing_page: '/pricing/',
		ts: 1790000000,
	} );
} );

test( 'parseTouch drops unknown parameters and the query strings of landing page and referrer', () => {
	const touch = LCT.parseTouch(
		'https://example.com/contact?email=person%40example.com&utm_source=newsletter',
		'https://mail.example.org/inbox?token=abc',
		NOW
	);

	assert.equal( touch.utm_source, 'newsletter' );
	assert.equal( touch.landing_page, '/contact' );
	assert.equal( touch.referrer, 'https://mail.example.org/inbox' );
	assert.ok( ! JSON.stringify( touch ).includes( 'person' ) );
	assert.ok( ! JSON.stringify( touch ).includes( 'token' ) );
} );

test( 'parseTouch trims and decodes free text and drops an over-limit click id whole', () => {
	const touch = LCT.parseTouch( 'https://example.com/?utm_source=%20my+source%20&gclid=' + 'x'.repeat( 500 ), '', NOW );

	assert.equal( touch.utm_source, 'my source' );
	assert.equal( touch.gclid, undefined );
} );

test( 'parseTouch returns an empty object for an invalid URL and ignores a bad referrer', () => {
	assert.deepEqual( LCT.parseTouch( 'not a url', '', NOW ), {} );
	assert.equal( LCT.parseTouch( 'https://example.com/', 'nonsense', NOW ).referrer, undefined );
} );

test( 'hasCampaignData is true for UTM values and click ids only', () => {
	assert.equal( LCT.hasCampaignData( { utm_source: 'x' } ), true );
	assert.equal( LCT.hasCampaignData( { msclkid: 'x' } ), true );
	assert.equal( LCT.hasCampaignData( { landing_page: '/', referrer: 'https://a.test/', ts: 1 } ), false );
	assert.equal( LCT.hasCampaignData( null ), false );
} );

test( 'isExternalReferrer compares host names', () => {
	assert.equal( LCT.isExternalReferrer( 'https://www.google.com/', 'example.com' ), true );
	assert.equal( LCT.isExternalReferrer( 'https://example.com/about', 'example.com' ), false );
	assert.equal( LCT.isExternalReferrer( '', 'example.com' ), false );
	assert.equal( LCT.isExternalReferrer( 'nonsense', 'example.com' ), false );
} );

test( 'mergeTouches: the first visit sets both first and last touch', () => {
	const current = { utm_source: 'google', landing_page: '/', ts: 1 };

	assert.deepEqual( LCT.mergeTouches( null, current, 'example.com' ), { first: current, last: current } );
} );

test( 'mergeTouches: a later campaign visit replaces last touch and keeps first touch', () => {
	const first = { utm_source: 'google', landing_page: '/', ts: 1 };
	const current = { utm_source: 'newsletter', landing_page: '/offer', ts: 2 };
	const merged = LCT.mergeTouches( { first, last: first }, current, 'example.com' );

	assert.deepEqual( merged.first, first );
	assert.deepEqual( merged.last, current );
} );

test( 'mergeTouches: a direct or internal page view does not overwrite last touch', () => {
	const first = { utm_source: 'google', landing_page: '/', ts: 1 };
	const stored = { first, last: first };

	const direct = { landing_page: '/contact', ts: 2 };
	const internal = { landing_page: '/contact', referrer: 'https://example.com/', ts: 3 };

	assert.deepEqual( LCT.mergeTouches( stored, direct, 'example.com' ).last, first );
	assert.deepEqual( LCT.mergeTouches( stored, internal, 'example.com' ).last, first );
} );

test( 'mergeTouches: an external referrer without parameters counts as a new last touch', () => {
	const first = { utm_source: 'google', landing_page: '/', ts: 1 };
	const current = { landing_page: '/blog', referrer: 'https://news.example.org/story', ts: 2 };

	assert.deepEqual( LCT.mergeTouches( { first, last: first }, current, 'example.com' ).last, current );
} );

test( 'flattenAttribution gives every first_ and last_ key, empty when unknown', () => {
	const flat = LCT.flattenAttribution( { first: { utm_source: 'a', ts: 5 }, last: { gclid: 'b' } } );

	assert.equal( flat.first_utm_source, 'a' );
	assert.equal( flat.first_ts, '5' );
	assert.equal( flat.last_gclid, 'b' );
	assert.equal( flat.last_utm_source, '' );
	assert.equal( Object.keys( flat ).length, LCT.TOUCH_KEYS.length * 2 );
	assert.equal( LCT.flattenAttribution( null ).first_utm_source, '' );
} );

test( 'generateEventId returns valid, distinct ids, also without crypto.randomUUID', () => {
	const a = LCT.generateEventId();
	const b = LCT.generateEventId();
	const fallback = LCT.generateEventId( {} );

	assert.ok( LCT.isValidEventId( a ) );
	assert.notEqual( a, b );
	assert.match( fallback, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/ );
} );

test( 'isValidEventId rejects short, long and unsafe values', () => {
	assert.equal( LCT.isValidEventId( 'abc' ), false );
	assert.equal( LCT.isValidEventId( 'a'.repeat( 65 ) ), false );
	assert.equal( LCT.isValidEventId( '<script>alert(1)</script>' ), false );
	assert.equal( LCT.isValidEventId( 12345678 ), false );
} );

/* ChatGPT Ads click reference (oppref) */

// A synthetic 240-character value. It is not shaped after any real oppref.
const OPPREF = 'test-oppref-' + '0123456789'.repeat( 22 ) + 'abcde_==';

test( 'oppref is in the parameter list next to the other click ids', () => {
	assert.ok( LCT.PARAMS.includes( 'oppref' ) );
	assert.ok( LCT.TOUCH_KEYS.includes( 'oppref' ) );
	assert.equal( OPPREF.length, 240 );
} );

test( 'parseTouch keeps oppref together with UTM parameters', () => {
	const touch = LCT.parseTouch( 'https://example.com/book?utm_source=chatgpt&oppref=demo_A', '', NOW );

	assert.deepEqual( touch, {
		utm_source: 'chatgpt',
		oppref: 'demo_A',
		landing_page: '/book',
		ts: 1790000000,
	} );
	assert.equal( LCT.hasCampaignData( touch ), true );
} );

test( 'parseTouch counts a URL with only oppref as a campaign touch', () => {
	const touch = LCT.parseTouch( 'https://example.com/book?oppref=demo_B', '', NOW );

	assert.deepEqual( touch, { oppref: 'demo_B', landing_page: '/book', ts: 1790000000 } );
	assert.equal( LCT.hasCampaignData( touch ), true );
	assert.equal( LCT.hasCampaignData( { oppref: 'x' } ), true );
} );

test( 'parseTouch still drops unknown parameters next to oppref', () => {
	const touch = LCT.parseTouch( 'https://example.com/book?utm_source=chatgpt&unknown=demo_D&oppref=demo_E', '', NOW );

	assert.deepEqual( Object.keys( touch ).sort(), [ 'landing_page', 'oppref', 'ts', 'utm_source' ] );
	assert.ok( ! JSON.stringify( touch ).includes( 'demo_D' ) );
	assert.equal( LCT.hasCampaignData( LCT.parseTouch( 'https://example.com/book?unknown=demo_D', '', NOW ) ), false );
} );

test( 'parseTouch keeps a long oppref whole, padding included', () => {
	const plain = LCT.parseTouch( 'https://example.com/book?oppref=' + OPPREF, '', NOW );
	const encoded = LCT.parseTouch( 'https://example.com/book?oppref=' + encodeURIComponent( OPPREF ), '', NOW );

	assert.equal( plain.oppref, OPPREF );
	assert.equal( encoded.oppref, OPPREF );
} );

test( 'parseTouch keeps oppref up to 500 characters and drops longer click ids whole', () => {
	const kept = LCT.parseTouch( 'https://example.com/?oppref=' + 'o'.repeat( 500 ) + '&fbclid=' + 'f'.repeat( 200 ), '', NOW );
	const dropped = LCT.parseTouch(
		'https://example.com/?utm_campaign=' + 'c'.repeat( 800 ) + '&oppref=' + 'o'.repeat( 501 ) + '&fbclid=' + 'f'.repeat( 201 ),
		'',
		NOW
	);

	assert.equal( kept.oppref.length, 500 );
	assert.equal( kept.fbclid.length, 200 );
	assert.equal( dropped.oppref, undefined );
	assert.equal( dropped.fbclid, undefined );
	assert.equal( dropped.utm_campaign.length, 200 );
	assert.equal( LCT.hasCampaignData( dropped ), true, 'the UTM value still counts' );
} );

test( 'mergeTouches: an oppref-only visit replaces last touch and keeps first touch', () => {
	const first = { utm_source: 'google', gclid: 'g1', landing_page: '/', ts: 1 };
	const current = { oppref: OPPREF, landing_page: '/book', ts: 2 };
	const merged = LCT.mergeTouches( { first, last: first }, current, 'example.com' );

	assert.deepEqual( merged.first, first );
	assert.deepEqual( merged.last, current );
} );

test( 'mergeTouches: oppref stays in first and last touch after a direct visit', () => {
	const first = { oppref: OPPREF, landing_page: '/book', ts: 1 };
	const merged = LCT.mergeTouches( { first, last: first }, { landing_page: '/contact', ts: 2 }, 'example.com' );

	assert.equal( merged.first.oppref, OPPREF );
	assert.equal( merged.last.oppref, OPPREF );
} );

test( 'flattenAttribution gives first_oppref and last_oppref', () => {
	const flat = LCT.flattenAttribution( { first: { oppref: 'demo_A' }, last: { oppref: OPPREF } } );

	assert.equal( flat.first_oppref, 'demo_A' );
	assert.equal( flat.last_oppref, OPPREF );
	assert.equal( LCT.flattenAttribution( null ).last_oppref, '' );
} );

test( 'buildLeadEvent carries a long oppref in the attribution, uncut', () => {
	const evt = LCT.buildLeadEvent( 'generate_lead', 'event-id-0001', 1, 'cf7', {
		first: { oppref: OPPREF },
		last: { oppref: 'demo_B', utm_source: 'chatgpt' },
	} );

	assert.equal( evt.attribution.first.oppref, OPPREF );
	assert.equal( evt.attribution.last.oppref, 'demo_B' );
	assert.deepEqual( Object.keys( evt ).sort(), [ 'attribution', 'event', 'event_id', 'form_id', 'form_type' ] );
} );
