import type { Metadata } from "next";
import Link from "next/link";
import FeedbackButton from "@/components/FeedbackButton";
import Film from "@/components/Film";
import { CONTACT_EMAIL, GITHUB_URL, MORE_PROJECTS_URL, TRIPS_ON } from "@/lib/config";
import { loadIndex } from "@/lib/serverData";
import { STATES_PATH } from "@/lib/statePages";

export const metadata: Metadata = {
  title: "About",
  description: "How Sunday Line finds and scores driving and motorcycle roads across the United States, where the data comes from, and what it does with yours.",
  alternates: { canonical: "/about" },
};

export default async function About() {
  const data = await loadIndex();
  return (
    <div className="page">
      <h1>About Sunday Line</h1>
      <p className="lead">
        Sunday Line finds the roads that are fun to drive and ride across the United States: twisty, fast, paved, and quiet.
      </p>
      <p className="links">
        <a className="button" href={GITHUB_URL} target="_blank" rel="noopener noreferrer">Star on GitHub</a>
        <a className="button ghost" href={MORE_PROJECTS_URL} target="_blank" rel="noopener noreferrer">More projects by Ethan</a>
        <FeedbackButton>Send feedback</FeedbackButton>
      </p>

      <figure className="film" id="film">
        <Film />
        <figcaption>What Sunday Line does, in two minutes. Music only, no talking. The people and group in it are made up.</figcaption>
      </figure>
      <p className="links">
        {/* A plain page of its own (public/demo), so a plain link. */}
        <a className="button" href="/demo">Try the interactive demo</a>
      </p>

      <p>
        <Link href={STATES_PATH}>Best driving and motorcycle roads by state</Link>: the top roads in each state, from Alabama to Wyoming, and near hundreds of cities.
      </p>

      <h2 id="scoring">How roads are scored</h2>
      <p>
        Every road in the region comes from OpenStreetMap. We simulate driving it twice, the way a lap simulator works a
        race track: the car slows for each corner, brakes into it, and accelerates out. Once on the curves alone, capped at
        55 mph like the five real tracks we compare with (Laguna Seca, Road Atlanta, Lime Rock, Barber, and COTA), and once
        never over the speed limit.
      </p>
      <ul>
        <li><b>Twisty:</b> cornering, braking, and direction changes the curves ask for, compared with those tracks. 70 is track average. The speed limit doesn&apos;t change it.</li>
        <li><b>Speed:</b> how much the speed limit holds you back. A twisty road whose curves already slow you scores high even with a low limit; a straight road with a low limit scores low.</li>
        <li><b>Pavement:</b> how smooth and sound the pavement is likely to be. Where federal road data measured it (roughness and cracking, on most state highways), the score comes from those measurements. Where it didn&apos;t, some states&apos; own pavement surveys fill in, and the road&apos;s page says so with the survey&apos;s year when the state gives one. When three or more members rate a road&apos;s pavement and two thirds agree, their rating counts at the next data update, and a road checked as paved counts as paved and fine (70) right away. People&apos;s checks always win. A road nobody has measured shows &quot;not measured&quot;: its pavement counts as so-so (55 out of 100) and never raises a road&apos;s score, so roads known to be good come first. A road isn&apos;t left off for being in a city or town.</li>
        <li><b>Overall:</b> needs both Twisty and Speed, so a straight road and a twisty one with a needlessly low limit both score low. A very twisty road isn&apos;t marked down much for a low limit, since its curves call for one. Pavement counts next, then flow (few stops), elevation, quiet, and scenery. Heavy traffic (over 15,000 vehicles a day, where a count exists) or a lot of lights and stop signs lowers the whole score.</li>
        <li><b>Scenic:</b> what the land around the road looks like: mountains and views (USGS elevation), coast and big lakes, forest, open desert and range, and water (ESA WorldCover), plus parks and scenic byways. Towns and built-up land count against it. It counts least in Overall and has its own list.</li>
      </ul>
      <p>
        <b>Driver&apos;s roads</b> must be paved, not measured or rated rough, have a speed limit of at least 30 mph on
        most of their length (80%, or 60% for a road scoring 45 or more), score at least 30 Overall (45 if much of the road is under 35 mph), and not sit inside a fee area, an off-road park, or a park that may charge entry. Every kind of public road can
        make the list: backroads, city streets, and interstates. Private roads and unnamed driveways are left out.
        Roads whose aerial photos look like gravel wait in &quot;Needs a check&quot; until a person looks. So do
        backroads with no surface on the map that are usually gravel: Forest Service and BLM roads, and small roads with
        few or no buildings along them. Roads measured or rated rough stay off the list. Driver&apos;s roads can be as short as
        a mile, but ones under 1.9 miles come after the longer ones and aren&apos;t in the top lists. Every other list starts at 1.9 miles.
      </p>

      <h2>Labels</h2>
      <ul>
        <li><b>Candidate:</b> found from map data, not yet checked by members.</li>
        <li><b>Speed limits:</b> &quot;posted&quot; comes from the map, from members (two or more reporting the same limit, used at the next data update), from limits the state DOT reports to the Federal Highway Administration, or, in nine states, from the state&apos;s own signs and speed limit records; &quot;estimated&quot; is what roads like it in the same state are usually posted at, where no sign is recorded; &quot;state default&quot; is the limit the law sets where nothing is posted, such as 55 mph on most rural roads in North Carolina. Always follow the signs.</li>
      </ul>

      <h2 id="terms">Terms of use</h2>
      <p>Plain language, not legal advice.</p>
      <ul>
        <li>You are responsible for following traffic laws and posted speed limits. Illegal driving or riding activity is prohibited.</li>
        <li>Road information is estimated from public data and may be wrong or out of date. You use the app, and drive or ride any road, at your own risk.</li>
        <li>Plan your trip before you head out.</li>
        <li>You own and control what you post.</li>
        <li>Legal notices: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></li>
      </ul>

      <h2>Reviews and heads-ups</h2>
      <ul>
        <li>
          <b>How far would you go for it?</b> Reviews ask this instead of stars: Skip it, Fun if you&apos;re nearby,
          Worth a detour, or Worth a road trip. It means the same thing everywhere. To say a road is a local gem, tick
          &quot;One of the best roads around here&quot;.
        </li>
        <li>
          <b>Flags:</b> gravel or dirt, private or gated, closed, police often here, and poor pavement. When three
          members flag a road the same way, it gets a check and can move off Driver&apos;s roads.
        </li>
        <li>
          <b>Heads-ups</b> mark something on a road right now, like a crash or something in the lane. They end by
          themselves (1 to 12 hours, by kind), and they show without the poster&apos;s name. If one is posted on a road
          you saved to your spots, you get a notification.
        </li>
        <li>
          <b>Roads:</b> roads you review with &quot;I&apos;ve done it&quot; ticked show on your profile&apos;s Roads tab.
        </li>
      </ul>

      <h2 id="day-route">Day routes and meets</h2>
      <ul>
        <li>
          <b>Day route:</b> on any road, tap &quot;Add to day route&quot;. Your roads line up in a short order, and one
          link opens them all in Google Maps as stops. Plan it before you go. The route stays on this device.
          {TRIPS_ON && <> It also counts the license plate cameras on your roads and on the way between them, and the
          directions can go around the ones in between.</>}
        </li>
        {TRIPS_ON && <li>
          <b>Good roads along the way:</b> pick two places and the time you can spare. You get the roads between them
          worth a detour, how many minutes each one adds, and the best few together, with directions for your own maps app.
        </li>}
        <li>
          <b>Meets with a route:</b> an event can list the roads the group will drive. Members see the route when they
          see the location.
        </li>
      </ul>

      <h2 id="bounties">Bounties and rep</h2>
      <ul>
        <li>
          <b>Bounties</b> are roads whose surface or access needs a check, like a county road nobody has confirmed is
          paved. Seen one? Review it with what you found: paved, gravel or dirt, private or gated, or closed.
        </li>
        <li>
          <b>Rep</b> is paid only for answers that turn out right. When three members flag a road the same way, the site
          admin checks it; if it&apos;s confirmed, everyone who flagged it earns rep (a bounty pays a fifth of the
          road&apos;s Overall score, other checks 5). A flag that&apos;s turned down costs 3. Agreeing alone earns nothing.
        </li>
        <li>
          Accounts earn rep once they&apos;re a week old, up to 50 a day. Profiles show rep next to how often that
          member&apos;s checks were right, and members with 5 or more confirmed checks and at least 80% right are marked
          Trusted checker.
        </li>
        <li>
          A locked gate or a &ldquo;No trespassing&rdquo; sign is a complete answer: never go past one. Answer after your
          drive or ride, not while you&apos;re on the road.
        </li>
      </ul>

      <h2 id="offline">Roads with no signal</h2>
      <p>
        Good roads often have no signal. On a road&apos;s page, tap the download button next to Save to keep that road on
        your phone: its details and the map along it. Your own spots have it too, on their page and in Your spots. With
        no signal, open Sunday Line and what you kept is at the top of the list. Tap the button again to remove one. It
        all stays on this device only, and your own spots are removed when you sign out. Look them up before you go;
        directions still open in your own maps app, which needs its own offline maps.
      </p>

      <h2 id="credits">Data and credits</h2>
      <ul>
        <li>
          Road data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>,
          available under the Open Database License. Our scored road list is a derived database, also under the ODbL:{" "}
          <a href="/data/us/index.json">see the index</a> (updated {data.generated}; one file per map square in{" "}
          <a href="https://github.com/ethanmanco/sunday-line-data" target="_blank" rel="noopener noreferrer">the road data repository</a>).
        </li>
        <li>Base map: <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>, &copy; OpenMapTiles. Satellite view: USGS The National Map, and zoomed out, <a href="https://s2maps.eu" target="_blank" rel="noopener noreferrer">Sentinel-2 cloudless</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016, CC BY 4.0), then NASA&apos;s Blue Marble from <a href="https://www.earthdata.nasa.gov/gibs" target="_blank" rel="noopener noreferrer">Global Imagery Browse Services</a>. Hill shading: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener noreferrer">Terrain Tiles</a> on AWS Open Data (Mapzen, from USGS and other sources).</li>
        {TRIPS_ON && <li>Driving times and routes for good roads along the way, and the way between a day route&apos;s roads: &copy; <a href="https://openrouteservice.org" target="_blank" rel="noopener noreferrer">openrouteservice</a> by HeiGIT, data from OpenStreetMap (CC BY-SA 4.0).</li>}
        <li>License plate cameras: mapped by volunteers with <a href="https://deflock.org" target="_blank" rel="noopener noreferrer">DeFlock</a> in OpenStreetMap (ODbL), copied once a week. Only each camera&apos;s place and the way it faces are shown.</li>
        <li>Weather alerts, clouds, and weekend forecasts: National Weather Service (public domain). Past weather: NOAA Regional Climate Centers (ACIS). Northern lights forecast: NOAA Space Weather Prediction Center (public domain). Moon, eclipse, and meteor shower times are worked out on your device.</li>
        <li>Town search: US Census Bureau 2024 Gazetteer and American Community Survey (public domain). Town and road searches run on your device. Street addresses: US Census Bureau Geocoder (public domain).</li>
        <li>Elevation: USGS 3DEP. Aerial photos: USDA NAIP. Land cover: ESA WorldCover 2021 (CC BY 4.0).</li>
        <li>Road owner, surface, posted limits, traffic counts, and roughness: FHWA Highway Performance Monitoring System, 2024, with newer pavement measurements from 2025 (public domain).</li>
        <li>State pavement surveys, for roads the federal data didn&apos;t measure: North Carolina DOT, South Carolina DOT (2022), Ohio DOT Office of Pavement Engineering, Missouri DOT, Washington State DOT, Tennessee DOT, the Kentucky Transportation Cabinet, and Virginia DOT. The states provide them as is; scores made from them are ours.</li>
        <li>Louisiana speed limit signs: Louisiana Department of Transportation and Development, Roads and Highways open data (survey mostly from 2018).</li>
        <li>Speed limits elsewhere: signs from South Carolina DOT (2021), the West Virginia Division of Highways (2013 and 2014) and Missouri DOT; speed limit records from North Carolina DOT, Ohio DOT (approved speed zones), PennDOT, Tennessee DOT, MaineDOT and Virginia DOT. The states provide them as is, and limits change.</li>
        <li>Dirt roads on public land, and which need high clearance: US Forest Service road records and National Park Service roads and boundaries (public domain).</li>
        <li>Buildings and places: Overture Maps Foundation.</li>
        <li>The curvature approach follows the published method of the <a href="https://github.com/adamfranco/curvature" target="_blank" rel="noopener noreferrer">Curvature project</a>, written independently.</li>
      </ul>

      <h2 id="privacy">Your privacy</h2>
      <p>
        If you allow it, the map starts centered on you and distances are measured from where you are. Your exact
        location stays on your device. It is never sent to a server or saved. To load roads, map pictures, and
        heads-ups, the app asks for the part of the map on screen, so the services below see that area, and when the
        map opens on you, that area is around you. The address of this Sunday&apos;s line names a square about 60 miles
        across.
      </p>
      <ul>
        <li>
          Sunday Line runs on Vercel (the site) and Supabase (accounts and posts). Map pictures come from OpenFreeMap,
          the USGS, EOX and NASA (satellite), and Amazon Web Services (hill shading), and road files and camera spots from GitHub. Like any website,
          each one sees your IP address and which part of the map is loading, and nothing else from us.
        </li>
        <li>
          The license plate camera layer is one file for the whole country, so loading it shows nothing about where you
          are. A road&apos;s camera count comes from a small file for the area that road is in. &ldquo;DeFlock map&rdquo; on a camera opens DeFlock&apos;s map at that camera, only when you tap it.
        </li>
        <li>
          A street address you type in a search is sent only when you pick it to be looked up, through our server to the
          US Census Bureau, and we don&apos;t save it.
        </li>
        {TRIPS_ON && <li>
          Good roads along the way sends the places you pick, and the ends of the roads near them, through our
          server to openrouteservice (HeiGIT, in Germany) to work out the drive. It gets those points and nothing about
          you, and we don&apos;t save them. A day route or this Sunday&apos;s line does the same with a few points on its
          roads. A trip from your location counts from the nearest town, never your exact spot.
          A link you share to a trip names the two nearest towns and the roads you picked, never
          an address or your exact spot.
        </li>}
        <li>
          Weather alerts for a road or a route are asked for by our server, so the National Weather Service sees the
          road&apos;s area and not you. The card for what&apos;s in the sky tonight asks for clouds the same way, for an area
          about 60 miles across, when you open it. From Thursday to Sunday the map also asks whether it&apos;s a good
          weekend for a drive, for an area about 30 miles across around the middle of the map.
        </li>
        <li>
          Your email is used only to sign you in. It is never shown to other members. If you sign in with Google, we
          ask Google for your email address only, not your name or photo.
        </li>
        <li>
          Photos you upload are resized in your browser first, which removes hidden details such as where a photo was
          taken. GIFs keep their frames, but any hidden text in them is removed.
        </li>
        <li>
          A private profile shows your garage, gallery, follow lists, and the roads you&apos;ve done only to followers you approve.
          Your name, picture, and bio stay public. Your road reviews and road photos still show and count, but without
          your name to anyone you haven&apos;t approved. Heads-ups never show who posted them.
        </li>
        <li>Blocking someone is private: they aren&apos;t told. You stop following each other, and they can&apos;t follow you or see your garage and photos.</li>
        <li>Notifications are yours alone. Read ones are deleted after 60 days, all of them after 120.</li>
        <li>If you turn on notifications for a device, only that device&apos;s push address is stored. Turning them off or signing out removes it.</li>
        <li>
          If you turn on the Saturday reminder for this Sunday&apos;s line, we keep only that you want it. The part of the
          map it opens to stays on your device. If you say you&apos;re in for a line, we keep that Sunday and the line&apos;s
          part of the map (a square about 60 miles across), and show you as in: to anyone if your profile is public, or to followers you approved if it&apos;s private.
        </li>
        <li>
          We count page views to see how the site is used: only the kind of page (and which road, on road pages),
          the hour, whether the visitor is signed in, whether they&apos;ve been here before (the date of the last visit
          stays on the device), and one word for where a visit came from (like &quot;Google&quot; or &quot;Reddit&quot;,
          never the address). Nothing else about you, your device, or where you are is kept, and browsers with Do Not Track or Global
          Privacy Control aren&apos;t counted. Neither are search engines and other bots.
        </li>
        <li>
          We also use Vercel Web Analytics, which counts visitors without cookies. It gets the same cleaned-up page
          addresses (no group, chat, profile or invite ids, no spot links), and nothing from browsers with Do Not Track
          or Global Privacy Control. Vercel also notes which country a visit comes from (never the city or address), the
          kind of device (phone or computer), and the site that sent it, and we see only totals for each.
        </li>
        <li>
          If you send feedback or report a bug, we keep what you wrote, the kind of page you were on (and which road, on
          a road page), your kind of device and browser, and your name if you&apos;re signed in. Only the site admin sees it.
        </li>
        <li>
          You can change or delete anything you post at any time. Deleting your account (in Settings) removes your
          profile, garage, photos, reviews, spots, the messages you sent, and any feedback you sent.
        </li>
      </ul>

      <p className="fine">Found a bug or have an idea? <FeedbackButton className="link">Send feedback</FeedbackButton>. Contact: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
    </div>
  );
}
