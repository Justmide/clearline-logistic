// Client-side mirrors of the standardized Air & Sea China Warehouse addresses
// Matches worker/lib/warehouses.js identically for instant offline/PWA rendering

export function getWarehouseAddresses(suiteId = "CL-UK-0000") {
  const cleanSuite = String(suiteId || "CL-UK-0000").trim().toUpperCase();

  const air = {
    channel: "air",
    label: "Air Shipping Address",
    badge: "AIR FREIGHT · 8–15 DAYS",
    hubName: "Shenzhen Bao'an Air Cargo Hub",
    recipientCn: `快线物流空运 (${cleanSuite})`,
    recipientEn: `ClearLine Air (${cleanSuite})`,
    phone: "+86 138 2345 6789",
    addressCn: `广东省深圳市宝安区福永街道物流产业园B栋302室 [空运-${cleanSuite}]`,
    addressEn: `Room 302, Building B, Fuyong Logistics Innovation Hub, Bao'an District, Shenzhen, Guangdong, China (AIR-${cleanSuite})`,
    postcode: "518101",
    markingCode: `AIR-${cleanSuite}`,
    supplierNote:
      "Mark outer carton with your Suite ID & AIR tag. Suitable for general & sensitive express air parcels.",
  };

  const sea = {
    channel: "sea",
    label: "Sea Shipping Address",
    badge: "SEA CARGO · 45–70 DAYS",
    hubName: "Guangzhou Sea Freight Consolidation Hub",
    recipientCn: `快线物流海运 (${cleanSuite})`,
    recipientEn: `ClearLine Sea (${cleanSuite})`,
    phone: "+86 139 2654 8812",
    addressCn: `广东省广州市白云区石井大道海运集散中心C区108号 [海运-${cleanSuite}]`,
    addressEn: `Bay 108, Zone C, Shijing Sea Cargo Consolidation Center, Baiyun District, Guangzhou, Guangdong, China (SEA-${cleanSuite})`,
    postcode: "510430",
    markingCode: `SEA-${cleanSuite}`,
    supplierNote:
      "Mark outer carton with your Suite ID & SEA tag. Ideal for heavy cartons, bulk commercial cargo & furniture.",
  };

  for (const item of [air, sea]) {
    item.supplierCopyText = [
      `收件人 (Recipient): ${item.recipientCn} / ${item.recipientEn}`,
      `电话 (Phone): ${item.phone}`,
      `收货地址 (Address CN): ${item.addressCn}`,
      `英文地址 (Address EN): ${item.addressEn}`,
      `邮编 (Postcode): ${item.postcode}`,
      `货件唛头 (Shipping Mark): ${item.markingCode}`,
    ].join("\n");
  }

  return { air, sea };
}

export function formatUkAddress(address) {
  if (!address) return "";
  if (typeof address === "string") return address;
  return [address.line1, address.line2, address.city, address.county, address.postcode, address.country]
    .filter(Boolean)
    .join(", ");
}
