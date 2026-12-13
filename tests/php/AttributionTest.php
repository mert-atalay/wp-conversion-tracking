<?php

declare( strict_types=1 );

namespace LCT\Tests;

use LCT\Attribution;

final class AttributionTest extends TestCase {

	public function test_reads_first_and_last_touch_from_hidden_fields(): void {
		$attribution = Attribution::from_request(
			array(
				'lct_first_utm_source'  => 'google',
				'lct_first_gclid'       => 'abc123',
				'lct_first_ts'          => '1790000000',
				'lct_last_utm_source'   => 'newsletter',
				'lct_last_landing_page' => '/offer/',
				'your-email'            => 'person@example.com',
			)
		);

		$this->assertSame(
			array(
				'first' => array(
					'utm_source' => 'google',
					'gclid'      => 'abc123',
					'ts'         => 1790000000,
				),
				'last'  => array(
					'utm_source'   => 'newsletter',
					'landing_page' => '/offer/',
				),
			),
			$attribution
		);
	}

	public function test_ignores_unknown_fields_and_non_scalar_values(): void {
		$attribution = Attribution::from_request(
			array(
				'lct_first_email'      => 'person@example.com',
				'lct_last_utm_source'  => array( 'google' ),
				'lct_third_utm_source' => 'x',
				'lct_last_utm_medium'  => 'cpc',
			)
		);

		$this->assertSame( array(), $attribution['first'] );
		$this->assertSame( array( 'utm_medium' => 'cpc' ), $attribution['last'] );
	}

	public function test_strips_markup_and_caps_the_length(): void {
		$attribution = Attribution::from_request(
			array(
				'lct_last_utm_source'   => '<script>alert(1)</script>google',
				'lct_last_utm_campaign' => str_repeat( 'a', 500 ),
				'lct_last_ts'           => 'not-a-number',
			)
		);

		// WordPress removes script elements with their content.
		$this->assertSame( 'google', $attribution['last']['utm_source'] );
		$this->assertSame( Attribution::MAX_LENGTH, strlen( $attribution['last']['utm_campaign'] ) );
		$this->assertArrayNotHasKey( 'ts', $attribution['last'] );
	}

	public function test_falls_back_to_the_cookie_when_the_form_has_no_fields(): void {
		$cookie = json_encode(
			array(
				'first' => array( 'utm_source' => 'bing', 'msclkid' => 'ms1', 'evil' => 'x' ),
				'last'  => array( 'utm_source' => '<b>bing</b>' ),
				'exp'   => 1890000000000,
			)
		);

		$attribution = Attribution::from_request( array( 'your-name' => 'A' ), $cookie );

		$this->assertSame( array( 'utm_source' => 'bing', 'msclkid' => 'ms1' ), $attribution['first'] );
		$this->assertSame( array( 'utm_source' => 'bing' ), $attribution['last'] );
	}

	public function test_hidden_fields_win_over_the_cookie(): void {
		$cookie = json_encode( array( 'first' => array( 'utm_source' => 'cookie' ) ) );

		$attribution = Attribution::from_request( array( 'lct_first_utm_source' => 'field' ), $cookie );

		$this->assertSame( 'field', $attribution['first']['utm_source'] );
	}

	/**
	 * @dataProvider bad_cookie_provider
	 */
	public function test_a_broken_cookie_gives_empty_attribution( string $cookie ): void {
		$this->assertSame(
			array(
				'first' => array(),
				'last'  => array(),
			),
			Attribution::from_request( array(), $cookie )
		);
	}

	public function test_oppref_is_an_allowed_key_next_to_the_other_click_ids(): void {
		$this->assertContains( 'oppref', Attribution::KEYS );
		$this->assertSame(
			array( 'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'oppref' ),
			array_values( array_intersect( Attribution::KEYS, array( 'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'oppref' ) ) )
		);
	}

	public function test_reads_oppref_for_first_and_last_touch_from_hidden_fields(): void {
		$attribution = Attribution::from_request(
			array(
				'lct_first_oppref'     => 'demo_A',
				'lct_first_utm_source' => 'chatgpt',
				'lct_last_oppref'      => 'demo_B',
				'lct_last_unknown'     => 'demo_D',
				'oppref'               => 'not-a-touch-field',
			)
		);

		$this->assertSame(
			array(
				'first' => array(
					'utm_source' => 'chatgpt',
					'oppref'     => 'demo_A',
				),
				'last'  => array( 'oppref' => 'demo_B' ),
			),
			$attribution
		);
	}

	public function test_a_long_oppref_is_kept_whole_and_a_padded_one_is_dropped(): void {
		$token = self::oppref_token();

		$attribution = Attribution::from_request(
			array(
				'lct_first_oppref' => $token,
				'lct_last_oppref'  => '  ' . $token . "\n",
			)
		);

		$this->assertSame( 240, strlen( $token ) );
		$this->assertSame( $token, $attribution['first']['oppref'] );
		$this->assertArrayNotHasKey( 'oppref', $attribution['last'] );
	}

	public function test_click_ids_over_their_limit_are_dropped_whole_while_free_text_is_cut(): void {
		$attribution = Attribution::from_request(
			array(
				'lct_first_oppref'      => str_repeat( 'o', 500 ),
				'lct_first_gclid'       => str_repeat( 'g', 200 ),
				'lct_last_oppref'       => str_repeat( 'o', 501 ),
				'lct_last_fbclid'       => str_repeat( 'f', 201 ),
				'lct_last_gclid'        => str_repeat( 'g', 800 ),
				'lct_last_utm_campaign' => str_repeat( 'c', 800 ),
			)
		);

		$this->assertSame( 500, Attribution::max_length( 'oppref' ) );
		$this->assertSame( Attribution::MAX_LENGTH, Attribution::max_length( 'gclid' ) );
		$this->assertSame( 500, strlen( $attribution['first']['oppref'] ) );
		$this->assertSame( 200, strlen( $attribution['first']['gclid'] ) );
		$this->assertSame( array( 'utm_campaign' => str_repeat( 'c', 200 ) ), $attribution['last'] );
	}

	public function test_markup_or_an_array_in_oppref_drops_the_whole_value(): void {
		$attribution = Attribution::from_request(
			array(
				'lct_first_oppref'     => '<script>alert(1)</script>test-ref_1==',
				'lct_first_utm_source' => 'chatgpt',
				'lct_last_oppref'      => array( 'test-ref' ),
			)
		);

		$this->assertSame( array( 'utm_source' => 'chatgpt' ), $attribution['first'] );
		$this->assertSame( array(), $attribution['last'] );
	}

	public function test_oppref_is_read_from_the_cookie_when_the_form_has_no_fields(): void {
		$token  = self::oppref_token();
		$cookie = json_encode(
			array(
				'first' => array( 'oppref' => $token, 'unknown' => 'demo_D' ),
				'last'  => array( 'oppref' => $token, 'utm_source' => 'chatgpt' ),
				'exp'   => 1890000000000,
			)
		);

		$attribution = Attribution::from_request( array( 'your-name' => 'A' ), $cookie );

		$this->assertSame( array( 'oppref' => $token ), $attribution['first'] );
		$this->assertSame( array( 'utm_source' => 'chatgpt', 'oppref' => $token ), $attribution['last'] );
	}

	/**
	 * A synthetic 240-character value. It is not shaped after any real oppref.
	 */
	public static function oppref_token(): string {
		return 'test-oppref-' . str_repeat( '0123456789', 22 ) . 'abcde_==';
	}

	public static function bad_cookie_provider(): array {
		return array(
			'not json'     => array( '{broken' ),
			'json string'  => array( '"hello"' ),
			'wrong shape'  => array( '{"first":"x","last":[1,2]}' ),
			'empty string' => array( '' ),
		);
	}
}
