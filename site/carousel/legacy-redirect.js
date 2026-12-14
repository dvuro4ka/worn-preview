/* Старые ссылки на главную (#catalog, #filters, #item-…) перенаправляются в каталог.
   Лежит отдельным файлом, потому что политика CSP запрещает inline-скрипты. */
(function () {
  var h = location.hash;
  var q = location.search || "";
  if (h === "#catalog") location.replace("catalog.html" + q);
  else if (h === "#filters") location.replace("catalog.html" + q + "#filters");
  else if (/^#item-[0-9a-f-]{36}$/i.test(h)) location.replace("catalog.html" + q + h);
})();
