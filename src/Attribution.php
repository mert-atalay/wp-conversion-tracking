<?php
/**
 * Reads and sanitises attribution data sent with a form submission.
 *
 * @package LCT
 */

namespace LCT;

defined( 'ABSPATH' ) || exit;

/**
 * Attribution fields.
 */
final class Attribution {

	public const COOKIE = 'lct_attr';

	/**
	 * Free text is cut at this length. A click id longer than its limit is dropped.
	 */
	public const MAX_LENGTH = 200;

	/**
	 * Click ids are opaque identifiers. They are kept exactly as received or not at all.
	 */
	public const CLICK_IDS = array( 'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'oppref' );

	/**
	 * Limits that differ from MAX_LENGTH.
	 *
	 * OpenAI publishes no maximum length for oppref. 500 is this plugin's limit.
	 * Keep in sync with KEY_MAX_LENGTH in assets/js/lct.js.
	 */
	public const KEY_MAX_LENGTH = array(
		'oppref' => 500,
	);

	/**
	 * Printable ASCII (0x21 to 0x7E) without % < > \ " '. Same rule as assets/js/lct.js.
	 */
	public const CLICK_ID_PATTERN   = '/^[\x21-\x7E]+\z/';
	public const CLICK_ID_FORBIDDEN = '/[%<>\\\\"\']/';

	public const TOUCHES = array( 'first', 'last' );

	public const KEYS = array(
		'utm_source',
		'utm_medium',
		'utm_campaign',
		'utm_term',
		'utm_content',
		'gclid',
		'gbraid',
		'wbraid',
		'fbclid',
		'msclkid',
		'oppref',
		'landing_page',
		'referrer',
		'ts',
	);

	/**
	 * Builds the attribution array for a submission.
	 *
	 * Hidden fields named lct_first_* and lct_last_* win. If the form carried
	 * none, the attribution cookie is used instead.
	 *
	 * @param array<string, mixed> $post        Unslashed request fields.
	 * @param string               $cookie_json Unslashed value of the attribution cookie.
	 * @return array{first: array<string, string|int>, last: array<string, string|int>}
	 */
	public static function from_request( array $post, string $cookie_json = '' ): array {
		$raw = array();

		foreach ( self::TOUCHES as $touch ) {
			foreach ( self::KEYS as $key ) {
				$field = 'lct_' . $touch . '_' . $key;

				if ( isset( $post[ $field ] ) ) {
					$raw[ $touch ][ $key ] = $post[ $field ];
				}
			}
		}

		$attribution = self::sanitize( $raw );

		if ( array() === $attribution['first'] && array() === $attribution['last'] && '' !== $cookie_json ) {
			$decoded = json_decode( $cookie_json, true );

			if ( is_array( $decoded ) ) {
				$attribution = self::sanitize( $decoded );
			}
		}

		return $attribution;
	}

	/**
	 * Keeps known keys only. Free text becomes a short plain string. A click id
	 * is kept unchanged or left out, see clean_click_id().
	 *
	 * @param array<mixed> $raw Untrusted data shaped like [ 'first' => [...], 'last' => [...] ].
	 * @return array{first: array<string, string|int>, last: array<string, string|int>}
	 */
	public static function sanitize( array $raw ): array {
		$clean = array(
			'first' => array(),
			'last'  => array(),
		);

		foreach ( self::TOUCHES as $touch ) {
			if ( ! isset( $raw[ $touch ] ) || ! is_array( $raw[ $touch ] ) ) {
				continue;
			}

			foreach ( self::KEYS as $key ) {
				$value = $raw[ $touch ][ $key ] ?? '';

				if ( ! is_scalar( $value ) ) {
					continue;
				}

				if ( in_array( $key, self::CLICK_IDS, true ) ) {
					$value = self::clean_click_id( $key, $value );

					if ( '' !== $value ) {
						$clean[ $touch ][ $key ] = $value;
					}

					continue;
				}

				if ( 'ts' === $key ) {
					$value = absint( $value );

					if ( $value > 0 ) {
						$clean[ $touch ][ $key ] = $value;
					}

					continue;
				}

				$value = mb_substr( sanitize_text_field( (string) $value ), 0, self::MAX_LENGTH );

				if ( '' !== $value ) {
					$clean[ $touch ][ $key ] = $value;
				}
			}
		}

		return $clean;
	}

	/**
	 * Maximum length of a click id. Values are ASCII, so characters and bytes are the same.
	 *
	 * @param string $key Click id key, e.g. "gclid" or "oppref".
	 */
	public static function max_length( string $key ): int {
		return self::KEY_MAX_LENGTH[ $key ] ?? self::MAX_LENGTH;
	}

	/**
	 * Returns a click id unchanged when it is acceptable, otherwise an empty string.
	 *
	 * Acceptable: a string of 1 to max_length() characters, printable ASCII,
	 * without % < > \ " '. As a last gate the value must pass
	 * sanitize_text_field() unchanged. Nothing is trimmed, cut or converted.
	 *
	 * @param string $key   Click id key.
	 * @param mixed  $value Untrusted value.
	 */
	public static function clean_click_id( string $key, $value ): string {
		if ( ! is_string( $value ) ) {
			return '';
		}

		$length = strlen( $value );

		if ( $length < 1 || $length > self::max_length( $key ) ) {
			return '';
		}

		if ( 1 !== preg_match( self::CLICK_ID_PATTERN, $value ) || 1 === preg_match( self::CLICK_ID_FORBIDDEN, $value ) ) {
			return '';
		}

		return sanitize_text_field( $value ) === $value ? $value : '';
	}
}
