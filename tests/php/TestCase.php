<?php

declare( strict_types=1 );

namespace LCT\Tests;

use Brain\Monkey;
use Brain\Monkey\Functions;
use Mockery\Adapter\Phpunit\MockeryPHPUnitIntegration;
use PHPUnit\Framework\TestCase as BaseTestCase;

/**
 * Base test case with simple stand-ins for the WordPress functions the plugin calls.
 */
abstract class TestCase extends BaseTestCase {

	use MockeryPHPUnitIntegration;

	/** Value returned by get_option(), keyed by option name. */
	protected array $options = array();

	protected function setUp(): void {
		parent::setUp();
		Monkey\setUp();

		$this->options = array();

		Functions\stubTranslationFunctions();
		Functions\stubEscapeFunctions();

		Functions\stubs(
			array(
				'absint'              => static fn( $value ) => abs( (int) $value ),
				'sanitize_text_field' => array( self::class, 'sanitize_text_field' ),
				'sanitize_key'        => static fn( $value ) => (string) preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $value ) ),
				'is_email'            => static fn( $value ) => false !== filter_var( $value, FILTER_VALIDATE_EMAIL ) ? $value : false,
				'wp_json_encode'      => static fn( $value ) => json_encode( $value ),
				'wp_generate_uuid4'   => static fn() => '11111111-2222-4333-8444-555555555555',
				'wp_unslash'          => static fn( $value ) => $value,
				'home_url'            => static fn() => 'https://example.com',
				'esc_url_raw'         => static function ( $url, $protocols = null ) {
					$url = (string) $url;

					if ( '' === $url ) {
						return '';
					}

					if ( ! preg_match( '#^([a-z][a-z0-9+.\-]*):#i', $url, $match ) ) {
						return 'http://' . $url;
					}

					return in_array( strtolower( $match[1] ), $protocols ?? array( 'http', 'https' ), true ) ? $url : '';
				},
			)
		);

		Functions\when( 'get_option' )->alias(
			fn( $name, $fallback = false ) => $this->options[ $name ] ?? $fallback
		);
		Functions\when( 'update_option' )->alias(
			function ( $name, $value ) {
				$this->options[ $name ] = $value;
				return true;
			}
		);
		Functions\when( 'delete_option' )->alias(
			function ( $name ) {
				unset( $this->options[ $name ] );
				return true;
			}
		);
	}

	/**
	 * Port of WordPress's sanitize_text_field(), i.e. _sanitize_text_fields( $str, false ),
	 * with wp_check_invalid_utf8(), wp_pre_kses_less_than() and wp_strip_all_tags()
	 * inlined (wp-includes/formatting.php, GPL-2.0-or-later). Follows the same
	 * steps, including the removal of percent-encoded sequences. Filters are not applied.
	 *
	 * @param mixed $str Raw value.
	 */
	public static function sanitize_text_field( $str ): string {
		if ( is_object( $str ) || is_array( $str ) ) {
			return '';
		}

		$str = (string) $str;

		// wp_check_invalid_utf8() without $strip: invalid UTF-8 becomes an empty string.
		$filtered = mb_check_encoding( $str, 'UTF-8' ) ? $str : '';

		if ( str_contains( $filtered, '<' ) ) {
			// wp_pre_kses_less_than(): a "<" that does not start a tag is escaped.
			$filtered = (string) preg_replace_callback(
				'%<[^>]*?((?=<)|>|$)%',
				static fn( array $m ): string => str_contains( $m[0], '>' ) ? $m[0] : htmlspecialchars( $m[0], ENT_QUOTES, 'UTF-8', false ),
				$filtered
			);

			// wp_strip_all_tags( $filtered, false ).
			$filtered = (string) preg_replace( '@<(script|style)[^>]*?>.*?</\\1>@si', '', $filtered );
			$filtered = trim( strip_tags( $filtered ) );

			$filtered = str_replace( "<\n", "&lt;\n", $filtered );
		}

		$filtered = trim( (string) preg_replace( '/[\r\n\t ]+/', ' ', $filtered ) );

		$found = false;
		while ( preg_match( '/%[a-f0-9]{2}/i', $filtered, $match ) ) {
			$filtered = str_replace( $match[0], '', $filtered );
			$found    = true;
		}

		if ( $found ) {
			$filtered = trim( (string) preg_replace( '/ +/', ' ', $filtered ) );
		}

		return $filtered;
	}

	protected function tearDown(): void {
		Monkey\tearDown();
		parent::tearDown();
	}
}
