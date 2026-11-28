import { useEffect, useState } from "react";
import { Quote } from "lucide-react";

import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { cn } from "@/lib/utils";

/** How long each testimonial stays up before the next one slides in. */
const SLIDE_MS = 11_000;

interface Testimonial {
  quote: string;
  name: string;
  role: string;
  city: string;
}

// The Lagos quote is the one already on the site. The other two come from the
// school office in Ibadan and Enugu, so the page speaks for three cities.
const TESTIMONIALS: Testimonial[] = [
  {
    quote: "This app is great and even works offline when there's an internet break.",
    name: "Bimbo",
    role: "School administrator",
    city: "Lagos",
  },
  {
    quote:
      "One of the things we love most about GoGuard is its simplicity. Our staff can easily monitor pupil entry and exit, while parents feel more confident knowing their children's movements are properly recorded.",
    name: "Mrs Adeyemi",
    role: "Head teacher",
    city: "Ibadan",
  },
  {
    quote:
      "Managing school operations has never been this seamless. From monitoring pupil attendance to keeping parents informed, GoGuard gives us better control and peace of mind. It's an excellent investment for any school.",
    name: "Mr Okonkwo",
    role: "School proprietor",
    city: "Enugu",
  },
];

export function Testimonials() {
  const [api, setApi] = useState<CarouselApi>();
  const [selected, setSelected] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);
  // A press or tap on a quote holds the slide while the reader reads it.
  const [held, setHeld] = useState(false);

  const paused = hovering || focused || tabHidden || held;

  useEffect(() => {
    if (!api) return;
    const update = () => setSelected(api.selectedScrollSnap());
    update();
    api.on("select", update);
    api.on("reInit", update);
    return () => {
      api.off("select", update);
      api.off("reInit", update);
    };
  }, [api]);

  // The clock restarts on every slide change and while anything is paused, so a
  // reader never loses the start of the next testimonial.
  useEffect(() => {
    if (!api || paused) return;
    const slides = api.scrollSnapList().length;
    if (slides < 2) return;
    const timer = window.setTimeout(() => {
      if (api.canScrollNext()) api.scrollNext();
      else api.scrollTo(0);
    }, SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [api, paused, selected]);

  // Coming back to the tab should not jump several testimonials at once.
  useEffect(() => {
    const onVisibility = () => setTabHidden(document.visibilityState !== "visible");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  return (
    <div
      className="mt-8"
      role="region"
      aria-roledescription="carousel"
      aria-label="What schools say about GoGuard"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => {
        setHovering(false);
        setHeld(false);
      }}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={() => setFocused(false)}
      onPointerDown={(e) => {
        if (e.pointerType !== "mouse") setHeld(true);
      }}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      onPointerLeave={() => setHeld(false)}
    >
      <Carousel setApi={setApi} opts={{ loop: true, align: "start" }}>
        <CarouselContent className="items-stretch">
          {TESTIMONIALS.map((t, i) => (
            <CarouselItem key={t.name}>
              <figure
                className={cn(
                  "max-w-3xl border-l-2 border-signal pl-6 transition-opacity sm:pl-8",
                  i === selected ? "opacity-100" : "opacity-60",
                )}
              >
                <Quote className="size-8 text-primary" aria-hidden />
                <blockquote className="mt-4 font-display text-xl leading-relaxed text-balance select-none sm:text-2xl">
                  “{t.quote}”
                </blockquote>
                <figcaption className="mt-5 text-sm">
                  <span className="font-semibold">{t.name}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {t.role} · {t.city}
                  </span>
                </figcaption>
              </figure>
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>

      <div className="mt-8 flex items-center gap-2 pl-6 sm:pl-8">
        {TESTIMONIALS.map((t, i) => (
          <button
            key={t.name}
            type="button"
            aria-label={`Show the testimonial from ${t.name}, ${t.city}`}
            aria-current={i === selected}
            onClick={() => api?.scrollTo(i)}
            className={cn(
              "h-2 rounded-full transition-all",
              i === selected ? "w-7 bg-primary" : "w-2 bg-border hover:bg-muted-foreground",
            )}
          />
        ))}
        <span className="sr-only">
          {paused
            ? "Paused. Press and hold to read, release to continue."
            : "Testimonials move on by themselves."}
        </span>
      </div>
    </div>
  );
}
