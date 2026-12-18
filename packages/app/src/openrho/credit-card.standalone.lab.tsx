import { OpenRhoErrorCard } from "./credit-card"

export default {
  title: "App/OpenRho/Error card",
  id: "app-openrho-error-card",
}

/** A turn error with none of the app's providers around it, as in session-ui's own stories: OpenCode's card. */
export const OutsideTheApp = {
  render: () => <OpenRhoErrorCard message="Provider blocked the response: Request declined." />,
}
