"use client";

import { useState } from "react";
import { FILM_HD_URL, FILM_TALL_URL, FILM_URL, FILM_WIDE_URL } from "@/lib/config";

/** One clear pixel: without a poster, Chrome paints grey over the still. */
const CLEAR = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * The film on the About page. A phone held upright gets the tall one (plan 98);
 * globals.css gives the box its shape and its still by the same rule, since a
 * poster can't change with the screen. The still goes once it plays, so it
 * doesn't show beside the picture if the phone is turned.
 */
export default function Film() {
  const [played, setPlayed] = useState(false);
  return (
    // Nothing but the still loads until someone presses play.
    <video controls playsInline preload="none" poster={CLEAR} className={played ? "played" : undefined} onPlaying={() => setPlayed(true)} width={1920} height={1080} aria-label="Sunday Line film: a tour of the map, road pages, map looks, day routes and groups">
      {/* The first one that fits is played: small for phones, sharp for bigger screens. */}
      <source src={FILM_TALL_URL} type="video/mp4" media="(max-width: 767px) and (orientation: portrait)" />
      <source src={FILM_URL} type="video/mp4" media="(max-width: 767px), (max-height: 500px)" />
      <source src={FILM_WIDE_URL} type={'video/mp4; codecs="av01.0.12M.10, mp4a.40.2"'} />
      <source src={FILM_HD_URL} type="video/mp4" />
      <a href={FILM_URL}>Watch the film</a>
    </video>
  );
}
