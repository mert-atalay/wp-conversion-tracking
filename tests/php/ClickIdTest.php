<?php

declare( strict_types=1 );

namespace LCT\Tests;

use Brain\Monkey\Functions;
use LCT\Attribution;
use LCT\Consent;
use LCT\Forwarder;
use LCT\LeadHandler;
use LCT\LeadLog;
use LCT\Settings;

/**
 * Click id rule, driven by tests/fixtures/click-ids.json. tests/js/click-ids.test.js
 * reads the same file, so the two runtimes cannot drift apart unnoticed.
 */
final class ClickIdTest extends TestCase {

	private static function fixture(): array {
		return json_decode( (string) file_get_contents( dirname( __DIR__ ) . '/fixtures/click-ids.json' ), true, 512, JSON_THROW_ON_ERROR );
	}

	/**
	 * @return mixed
	 */
	private static function case_value( array $c ) {
		return isset( $c['fill'] ) ? str_repeat( $c['fill'][0], $c['fill'][1] ) . ( $c['fill'][2] ?? '' ) : $c['value'];
	}

	public static function url_case_provider(): array {
		$cases = array();

		foreach ( self::fixture()['url_cases'] as $c ) {
			$cases[ $c['key'] . ' ' . $c['name'] ] = array( $c['key'], $c['raw'], $c['decoded'], $c['valid'] );
		}

		return $cases;
	}

	public static function value_case_provider(): array {
		$cases = array();

		foreach ( self::fixture()['url_cases'] as $c ) {
			$cases[ 'url: ' . $c['key'] . ' ' . $c['name'] ] = array( $c['key'], $c['decoded'], $c['valid'] );
		}

		foreach ( self::fixture()['value_cases'] as $c ) {
			$cases[ 'value: ' . $c['key'] . ' ' . $c['name'] ] = array( $c['key'], self::case_value( $c ), $c['valid'] );
		}

		return $cases;
	}

	public function test_the_click_id_list_and_limits_match_the_fixture(): void {
		$limits = self::fixture()['limits'];

		$this->assertSame( array( 'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'oppref' ), Attribution::CLICK_IDS );

		foreach ( Attribution::CLICK_IDS as $key ) {
			$limit = $limits[ $key ] ?? $limits['default'];

			$this->assertSame( $limit, Attribution::max_length( $key ), $key );
			$this->assertSame( str_repeat( 'x', $limit ), Attribution::clean_click_id( $key, str_repeat( 'x', $limit ) ), $key );
			$this->assertSame( '', Attribution::clean_click_id( $key, str_repeat( 'x', $limit + 1 ) ), $key );
		}
	}

	/**
	 * @dataProvider url_case_provider
	 */
	public function test_url_decoding_in_php_matches_the_fixture( string $key, string $raw, string $decoded, bool $valid ): void {
		// A browser posts the decoded value. PHP decodes the request the same way.
		$this->assertSame( $decoded, urldecode( $raw ) );
		$this->assertSame( $valid ? $decoded : '', Attribution::clean_click_id( $key, $decoded ) );
	}

	/**
	 * @dataProvider value_case_provider
	 *
	 * @param mixed $value Fixture value.
	 */
	public function test_a_submitted_click_id_is_kept_unchanged_or_dropped_whole( string $key, $value, bool $valid ): void {
		$attribution = Attribution::from_request(
			array(
				'lct_last_utm_source' => 'fixture',
				'lct_last_' . $key    => $value,
			)
		);

		$expected = array( 'utm_source' => 'fixture' );

		if ( $valid ) {
			$expected[ $key ] = $value;
		}

		$this->assertSame( $expected, $attribution['last'] );
	}

	/**
	 * @dataProvider value_case_provider
	 *
	 * @param mixed $value Fixture value.
	 */
	public function test_the_cookie_fallback_applies_the_same_rule( string $key, $value, bool $valid ): void {
		$cookie = json_encode(
			array(
				'first' => array( 'utm_source' => 'fixture' ),
				'last'  => array(
					'utm_source' => 'fixture',
					$key         => $value,
				),
				'exp'   => 4102444800000,
			)
		);

		$attribution = Attribution::from_request( array( 'your-name' => 'A' ), (string) $cookie );

		$this->assertSame( array( 'utm_source' => 'fixture' ), $attribution['first'] );
		$this->assertSame( $valid ? $value : null, $attribution['last'][ $key ] ?? null );
		$this->assertSame( 'fixture', $attribution['last']['utm_source'] );
	}

	/**
	 * @dataProvider value_case_provider
	 *
	 * @param mixed $value Fixture value.
	 */
	public function test_the_webhook_body_carries_the_exact_value_or_nothing( string $key, $value, bool $valid ): void {
		$this->options[ Settings::OPTION ] = array(
			'forward_enabled' => true,
			'endpoint_url'    => 'https://collect.example.com/lead',
		);

		$body = null;

		Functions\expect( 'wp_remote_post' )
			->once()
			->andReturnUsing(
				static function ( $url, $args ) use ( &$body ) {
					$body = $args['body'];
					return array();
				}
			);

		$handler = new LeadHandler( new Consent( static fn() => true ), new Forwarder(), new LeadLog(), static function (): void {} );
		$handler->process(
			'42',
			'cf7',
			'',
			array(
				'lct_event_id'        => 'browser-id-12345',
				'lct_last_utm_source' => 'fixture',
				'lct_last_' . $key    => $value,
			)
		);

		$last = json_decode( (string) $body, true )['attribution']['last'];

		$this->assertSame( 'fixture', $last['utm_source'] );

		if ( $valid ) {
			$this->assertSame( $value, $last[ $key ] );
		} else {
			$this->assertArrayNotHasKey( $key, $last );
		}
	}

	public function test_a_value_that_sanitize_text_field_would_change_is_dropped(): void {
		// Simulates a sanitize_text_field filter that alters the value. The gate discards it.
		Functions\when( 'sanitize_text_field' )->alias( static fn( $value ) => strtolower( (string) $value ) );

		$this->assertSame( '', Attribution::clean_click_id( 'gclid', 'Test-Ref' ) );
		$this->assertSame( 'test-ref', Attribution::clean_click_id( 'gclid', 'test-ref' ) );
	}

	public function test_the_wordpress_sanitiser_stub_removes_percent_sequences_like_wordpress(): void {
		// The reason a decoded %2B can never be accepted as a click id.
		$this->assertSame( 'ABCD', sanitize_text_field( 'AB%2BCD' ) );
		$this->assertSame( 'a2Bb', sanitize_text_field( 'a%252Bb' ) );
		$this->assertSame( 'google', sanitize_text_field( '<script>x</script>google' ) );
		$this->assertSame( 'a &lt; b', sanitize_text_field( "a < b\n" ) );
	}

	public function test_the_cookie_fallback_reads_a_reduced_fresh_cookie(): void {
		// The cookie copy the browser writes when the full record is too large:
		// utm_term was dropped from both touches, the click id is whole.
		$oppref = str_repeat( 'B', 500 );
		$cookie = json_encode(
			array(
				'first' => array(
					'utm_source'   => 'old',
					'landing_page' => '/',
					'ts'           => 1790000000,
				),
				'last'  => array(
					'utm_source'   => 'new',
					'utm_medium'   => 'cpc',
					'utm_campaign' => 'spring',
					'utm_content'  => 'ad-1',
					'oppref'       => $oppref,
					'landing_page' => '/',
					'ts'           => 1790000100,
				),
				'exp'   => 4102444800000,
			)
		);

		$attribution = Attribution::from_request( array(), (string) $cookie );

		$this->assertSame( 'old', $attribution['first']['utm_source'] );
		$this->assertSame( 'new', $attribution['last']['utm_source'] );
		$this->assertSame( $oppref, $attribution['last']['oppref'] );
		$this->assertSame( 1790000100, $attribution['last']['ts'] );
		$this->assertArrayNotHasKey( 'utm_term', $attribution['last'] );
	}
}
