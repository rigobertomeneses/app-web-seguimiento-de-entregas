# References

Public products and documentation whose **patterns** informed the sketches in [design/](design/) and the behaviour
described in [flows.md](flows.md). From each one the pattern was taken, never the brand, logo, colours, illustrations
or texts: the company in this project is fictitious and every screen text was written from scratch.

Each page was read on 2026-12-14. Where a page is a vendor's marketing text, it says what the product promises, not
how its screens look; that is noted.

## Dispatch panel

| Product | Page | What was taken |
|---|---|---|
| Onfleet — task status | [Help centre: task status](https://intercom.help/onfleet-4f83d83093ac/en/articles/15254788-task-status) | A side list next to the map with unassigned orders on top and assigned ones under their driver; the same status coding in the list, the map and the detail; a «delayed» mark on an order and on its driver |
| Onfleet — assignment and dispatching (marketing) | [onfleet.com/assignment-and-dispatching](https://onfleet.com/assignment-and-dispatching) | Automatic assignment with manual override at any time; exceptions (delays, failed deliveries) surfaced to the dispatcher |
| Tookan — auto-allocation methods | [Knowledge base: auto-allocation](https://help.jungleworks.com/knowledge-base/auto-allocation/) | «Nearest available» as the automatic rule; when nobody is eligible the order stays unassigned and the panel offers to retry |
| Tookan — dispatch software (marketing) | [jungleworks.com/tookan/dispatch-software](https://jungleworks.com/tookan/dispatch-software/) | Automatic assignment to free, nearby drivers; tracking delivered to the customer as a link |
| Spoke — live track your drivers | [Help centre: live tracking](https://help.spoke.com/en/articles/6206833-live-track-your-drivers) | The driver's live position as a dot; the travelled part of a route drawn apart from what is pending; focusing one driver. The page does not say what is shown when a position gets old, so the «no signal after 60 s» state is this project's own |
| Spoke — dispatch with live tracking (marketing) | [spoke.com/dispatch/live-tracking](https://spoke.com/dispatch/live-tracking) | Overview of the whole operation with zoom to one driver; the same estimated time for the dispatcher and the recipient |
| Shipday (marketing) | [shipday.com](https://www.shipday.com/) | A tray of unassigned orders with a direct «assign» action; candidate drivers listed with their distance and estimated minutes before choosing |

## Driver app

| Product | Page | What was taken |
|---|---|---|
| Onfleet — driver app (marketing) | [onfleet.com/driver-app](https://onfleet.com/driver-app) | List of stops → detail of one stop; proof of delivery as a step that blocks completion; keeps working without signal and syncs on reconnection; customer data hidden from the history once delivered |
| Shipday (marketing) | [shipday.com](https://www.shipday.com/) | One order per screen with one large main action |
| Uber Developers — delivery PIN | [Deliveries guide: PIN code](https://developer.uber.com/docs/deliveries/guides/pincode) | A 4-digit code only at delivery, which the recipient holds and the driver types to complete it. The page documents no attempt limit or lock: the three attempts are this project's own rule |

## Public tracking page

| Product | Page | What was taken |
|---|---|---|
| Onfleet — last-mile customer experience (marketing) | [onfleet.com/last-mile-customer-experience](https://onfleet.com/last-mile-customer-experience) | A tracking page with the driver's live position and an estimated time that keeps updating; the outcome shown on the same page |
| Uber — order status help | [Help: order status](https://help.uber.com/h/4148ea8b-c9d8-409d-b7bf-b2fcb019a498) | The map appears only once the order has been picked up; before that, the status alone with a sentence that explains why |
| Engadget — Uber Eats order tracking redesign (2019) | [engadget.com](https://www.engadget.com/2019/04/10/uber-eats-redesign-order-tracking/) | A cancelled or failed order explains what happened instead of showing a bare status |

## Patterns without a public reference

These were designed for this project; no page read above describes them:

- the driver marker with a heading arrow, on the panel and the tracking page;
- the order timeline with time, actor and reason of every change, on the panel's order detail;
- the five-step progress bar of the tracking page;
- the «Reconectando…» state on every client, and the driver drawn in gray with the age of their last position;
- the same neutral message for an invalid, unknown or expired tracking link.
