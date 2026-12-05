export default function Mark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="214 247 573 517" aria-hidden="true" className="mark">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M 777,339 L 568,361 C 534,366 516,385 503,407 C 481,444 449,470 408,489 C 367,508 347,539 355,579 C 364,626 410,656 483,676 C 526,688 572,707 605,737 C 501,754 398,738 327,699 C 253,658 224,598 238,529 C 251,468 289,425 353,389 C 380,374 399,353 410,326 C 429,279 465,257 512,257 C 550,257 582,278 605,309 Z M 531,306 a 17,17 0 1,0 0,34 a 17,17 0 1,0 0,-34 Z"
      />
    </svg>
  );
}
