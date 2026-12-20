var host = "https://res.example.com";
var rule = {
  title: "测试爬虫",
  host: host,
  url: "/api.php/provide/vod",
  searchUrl: "/api.php/provide/vod?wd=**",
  searchable: 1,
  home: function (pg) {
    return request(host + "/api.php/provide/vod?ac=list&pg=" + pg);
  },
  search: function (wd) {
    return request(host + "/api.php/provide/vod?wd=" + wd);
  },
};
