/** What the map shows while it loads (plan 94): a few faint roads. Not real ones, so there is nothing to get wrong. */
export default function MapSkeleton() {
  return (
    <div className="map-skeleton" aria-hidden="true">
      <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <path strokeWidth="5" d="M-20 700C120 660 170 740 280 700S420 560 520 590S640 700 740 640S820 470 930 480S1060 600 1170 540S1290 380 1400 400S1540 470 1640 420" />
        <path strokeWidth="3.5" d="M330 -20C300 90 390 130 370 230S250 330 300 430S450 480 520 590" />
        <path strokeWidth="3.5" d="M930 480C900 380 990 340 970 240S860 130 900 -20" />
        <path strokeWidth="3.5" d="M740 640C720 740 800 780 780 870S690 950 700 1020" />
        <path strokeWidth="3.5" d="M1170 540C1190 640 1110 700 1150 800S1290 880 1270 1020" />
        <path strokeWidth="2.5" d="M-20 300C80 330 110 250 200 280S310 340 300 430" />
        <path strokeWidth="2.5" d="M370 230C470 200 500 290 600 250S700 130 800 170S900 260 970 240" />
        <path strokeWidth="2.5" d="M970 240C1070 270 1110 180 1210 200S1330 290 1400 400" />
        <path strokeWidth="2.5" d="M1210 200C1240 110 1340 130 1370 50S1420 20 1430 -20" />
        <path strokeWidth="2.5" d="M280 700C270 800 180 820 200 910S130 980 120 1020" />
        <path strokeWidth="2.5" d="M280 700C370 740 390 830 490 820S640 890 780 870" />
        <path strokeWidth="2.5" d="M1150 800C1050 820 1010 740 920 780S850 880 780 870" />
        <path strokeWidth="2.5" d="M1150 800C1260 790 1300 700 1400 730S1530 820 1640 780" />
      </svg>
    </div>
  );
}
