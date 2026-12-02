export type HotelStayPhase = "UPCOMING" | "AWAITING_CHECK_IN" | "CURRENT" | "COMPLETED" | "NO_SHOW" | "CANCELLED" | "OTHER";
export type HotelCustomerRequestAction = "VIEW" | "CANCEL";
export type HotelCustomerStayAction = "VIEW" | "CONTACT_RECEPTION";

export type CustomerHotelDashboardProperty = {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  businessDate: string;
};

export type CustomerHotelDashboardRequestProperty = Pick<CustomerHotelDashboardProperty, "id" | "slug" | "name" | "timezone">;

export type CustomerHotelRequestDTO = {
  id: string;
  status: string;
  guestName: string;
  message: string | null;
  checkIn: string | null;
  checkOut: string | null;
  createdAt: string;
  updatedAt: string;
  property: CustomerHotelDashboardProperty;
  permittedActions: HotelCustomerRequestAction[];
};

export type CustomerHotelStayDTO = {
  id: string;
  reference: string;
  status: string;
  phase: HotelStayPhase;
  checkIn: string;
  checkOut: string;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  roomTypeName: string;
  property: CustomerHotelDashboardProperty;
  permittedActions: HotelCustomerStayAction[];
};

export type CustomerHotelDashboardDTO = {
  asOf: string;
  organizationId: string;
  requests: CustomerHotelRequestDTO[];
  stays: CustomerHotelStayDTO[];
  requestProperties: CustomerHotelDashboardRequestProperty[];
  limited: { requests: boolean; stays: boolean; requestProperties: boolean };
};
