const RECEIVING_ADDRESS = {
  recipientCn: "恋恋",
  recipientEn: "Lian Lian",
  phone: "18359901051",
  addressCn: "福建省福州市闽侯县南屿镇后山村小后山76号中世集团3号楼1楼 惠行顺达国际物流（272504*恋）室",
  addressEn: "Room 272504*恋, Huixing Shunda International Logistics, 1st Floor, Building 3, Zhongshi Group, No. 76 Xiaohoushan, Houshan Village, Nanyu Town, Minhou County, Fuzhou, Fujian, China",
  postcode: "",
  markingCode: "272504*恋",
};

export function getWarehouseAddresses(suiteId = "CL-UK-0000", overrides = {}) {
  const cleanSuite = String(suiteId).trim().toUpperCase();
  const address = { ...RECEIVING_ADDRESS, ...overrides };
  const makeAddress = (channel) => {
    const isAir = channel === "air";
    const item = {
      ...address,
      channel,
      label: isAir ? "Air Shipping Address" : "Sea Shipping Address",
      badge: isAir ? "AIR FREIGHT · 8–15 DAYS" : "SEA CARGO · 45–70 DAYS",
      hubName: "Huixing Shunda International Logistics",
      suiteId: cleanSuite,
      supplierNote: `Write the receiving code ${address.markingCode} clearly on every package. Keep your ClearLine suite (${cleanSuite}) in your shipment records.`,
    };
    item.supplierCopyText = [
      `收件人 (Recipient): ${item.recipientCn} / ${item.recipientEn}`,
      `电话号码 (Phone): ${item.phone}`,
      `收货地址 (Address CN): ${item.addressCn}`,
      `English address: ${item.addressEn}`,
      `物流代码 (Receiving code): ${item.markingCode}`,
    ].join("\n");
    return item;
  };

  return { air: makeAddress("air"), sea: makeAddress("sea") };
}

export async function getConfiguredWarehouseAddresses(db, suiteId = "CL-UK-0000") {
  const setting = await db.collection("appSettings").findOne({ _id: "china_warehouse" });
  return getWarehouseAddresses(suiteId, setting?.address || {});
}
