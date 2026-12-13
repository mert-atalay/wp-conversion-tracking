'use strict';

/*
 * Click id rule, driven by tests/fixtures/click-ids.json. tests/php/ClickIdTest.php
 * reads the same file, so the two runtimes cannot drift apart unnoticed.
 */

const test = require( 'node:test' );
const assert = require( 'node:assert/strict' );
const { LCT, makeWindow } = require( './helpers.js' );
const fixture = require( '../fixtures/click-ids.json' );

const NOW = 1790000000000;
const FAR_FUTURE = 4102444800000;

function caseValue( c ) {
	return c.fill ? c.fill[ 0 ].repeat( c.fill[ 1 ] ) + ( c.fill[ 2 ] || '' ) : c.value;
}

test( 'the click id list and limits match the fixture', () => {
	assert.deepEqual( LCT.CLICK_IDS, [ 'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'oppref' ] );

	LCT.CLICK_IDS.forEach( ( key ) => {
		const limit = fixture.limits[ key ] || fixture.limits.default;

		assert.equal( LCT.isValidClickId( key, 'x'.repeat( limit ) ), true, key + ' at its limit' );
		assert.equal( LCT.isValidClickId( key, 'x'.repeat( limit + 1 ) ), false, key + ' over its limit' );
	} );
} );

for ( const c of fixture.url_cases ) {
	test( `URL: ${ c.key } ${ c.name }`, () => {
		const url = 'https://example.com/book?utm_source=fixture&' + c.key + '=' + c.raw;
		const touch = LCT.parseTouch( url, '', NOW );

		assert.equal( new URLSearchParams( 'k=' + c.raw ).get( 'k' ), c.decoded, 'fixture decoding' );
		assert.equal( touch.utm_source, 'fixture', 'other fields are kept' );

		if ( c.valid ) {
			assert.equal( touch[ c.key ], c.decoded );
		} else {
			assert.equal( Object.prototype.hasOwnProperty.call( touch, c.key ), false );
		}
	} );
}

for ( const c of fixture.value_cases ) {
	test( `value: ${ c.key } ${ c.name }`, () => {
		const value = caseValue( c );

		assert.equal( LCT.isValidClickId( c.key, value ), c.valid );

		// A stored record with this value, read back, filled into a form and pushed.
		const win = makeWindow( { url: 'https://example.com/contact/', referrer: '' } );
		win.localStorage.setItem(
			'lct_attr',
			JSON.stringify( {
				first: { utm_source: 'fixture', ts: 1000 },
				last: { utm_source: 'fixture', [ c.key ]: value, ts: 1000 },
				exp: FAR_FUTURE,
			} )
		);

		const lct = LCT.create( win, { consentFallback: true } );
		lct.init();

		const last = lct.getAttribution().last;
		const field = win.document.querySelector( '#auto [name="lct_last_' + c.key + '"]' );
		const evt = lct.trackLead( win.document.querySelector( '#auto' ), { formId: 1, formType: 'cf7' } );
		const stored = JSON.parse( win.localStorage.getItem( 'lct_attr' ) ).last;

		assert.equal( last.utm_source, 'fixture', 'other fields are kept' );

		if ( c.valid ) {
			assert.equal( last[ c.key ], value );
			assert.equal( field.value, value );
			assert.equal( evt.attribution.last[ c.key ], value );
			assert.equal( stored[ c.key ], value );
		} else {
			assert.equal( Object.prototype.hasOwnProperty.call( last, c.key ), false );
			assert.equal( field, null );
			assert.equal( Object.prototype.hasOwnProperty.call( evt.attribution.last, c.key ), false );
			assert.equal( Object.prototype.hasOwnProperty.call( stored, c.key ), false, 'cleaned on read and written back clean' );
		}
	} );
}

test( 'two 501-character values with the same prefix are both dropped, not merged into one prefix', () => {
	const cases = fixture.value_cases.filter( ( c ) => c.fill && c.fill[ 0 ] === 'P' );
	const touches = cases.map( ( c ) =>
		LCT.parseTouch( 'https://example.com/?' + c.key + '=' + caseValue( c ), '', NOW )
	);

	assert.equal( cases.length, 2 );
	assert.notEqual( caseValue( cases[ 0 ] ), caseValue( cases[ 1 ] ) );
	touches.forEach( ( touch ) => {
		assert.equal( touch.oppref, undefined );
		assert.ok( ! JSON.stringify( touch ).includes( 'P'.repeat( 100 ) ) );
	} );
} );

test( 'a visit whose only campaign field is an invalid click id does not displace the last touch', () => {
	const earlier = { utm_source: 'google', gclid: 'test-gclid', landing_page: '/', ts: 1 };
	const invalid = LCT.parseTouch( 'https://example.com/book?oppref=AB%252BCD', '', NOW );
	const merged = LCT.mergeTouches( { first: earlier, last: earlier }, invalid, 'example.com' );

	assert.equal( LCT.hasCampaignData( invalid ), false );
	assert.equal( LCT.hasCampaignData( { oppref: 'test ref' } ), false );
	assert.deepEqual( merged.last, earlier );
} );

test( 'a valid UTM value next to an invalid click id is kept on its own', () => {
	const touch = LCT.parseTouch( 'https://example.com/book?utm_source=chatgpt&utm_medium=cpc&oppref=test+ref', '', NOW );

	assert.deepEqual( touch, { utm_source: 'chatgpt', utm_medium: 'cpc', landing_page: '/book', ts: 1790000000 } );
	assert.equal( LCT.hasCampaignData( touch ), true );
} );

test( 'free text is still cleaned and cut at 200 characters, unlike click ids', () => {
	const touch = LCT.parseTouch( 'https://example.com/?utm_campaign=%20' + 'c'.repeat( 300 ) + '&gclid=' + 'g'.repeat( 300 ), '', NOW );

	assert.equal( touch.utm_campaign, 'c'.repeat( 200 ) );
	assert.equal( touch.gclid, undefined );
} );
