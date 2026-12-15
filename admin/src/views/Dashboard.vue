<template>
  <div>
    <div v-if="loading" class="empty">加载中…</div>

    <template v-else-if="data">
      <!-- 核心指标 -->
      <div class="cards">
        <div class="card card--primary">
          <div class="card__label">累计成交额</div>
          <div class="card__value">¥{{ yuan(data.gmv) }}</div>
          <div class="card__foot">共 {{ data.orderCount }} 笔有效订单</div>
        </div>
        <div class="card">
          <div class="card__label">今日成交额</div>
          <div class="card__value">¥{{ yuan(data.todayGmv) }}</div>
          <div class="card__foot">今日 {{ data.todayOrderCount }} 笔</div>
        </div>
        <div class="card">
          <div class="card__label">进行中订阅</div>
          <div class="card__value">{{ data.activeSubscriptions }}</div>
          <div class="card__foot">定期配送计划</div>
        </div>
        <div class="card" :class="{ 'card--warn': data.pendingShipment > 0 }">
          <div class="card__label">待发货订单</div>
          <div class="card__value">{{ data.pendingShipment }}</div>
          <div class="card__foot">需及时处理</div>
        </div>
        <div class="card" :class="{ 'card--warn': data.pendingRefundCount > 0 }">
          <div class="card__label">待处理退款</div>
          <div class="card__value">{{ data.pendingRefundCount ?? 0 }}</div>
          <div class="card__foot">退款申请 / 失败待重试</div>
        </div>
        <div class="card">
          <div class="card__label">注册用户</div>
          <div class="card__value">{{ data.userCount }}</div>
          <div class="card__foot">全渠道累计</div>
        </div>
        <div class="card" :class="{ 'card--danger': data.lowStockCount > 0 }">
          <div class="card__label">库存预警</div>
          <div class="card__value">{{ data.lowStockCount }}</div>
          <div class="card__foot">库存 ≤ 20 的商品</div>
        </div>
      </div>

      <div class="grid2">
        <!-- 趋势 -->
        <div class="panel">
          <div class="panel__head">
            <h3>近 7 日成交趋势</h3>
          </div>
          <div class="bars">
            <div v-for="d in data.trend" :key="d.day" class="bar-item">
              <div class="bar-item__track">
                <div class="bar-item__fill" :style="{ height: barHeight(d.gmv) }"></div>
              </div>
              <div class="bar-item__value">{{ d.gmv > 0 ? yuan(d.gmv) : '' }}</div>
              <div class="bar-item__label">{{ d.day.slice(5) }}</div>
            </div>
            <div v-if="!data.trend.length" class="empty" style="width: 100%">暂无数据</div>
          </div>
          <p v-if="hasNoRevenue" class="chart-hint">
            近 7 日暂无成交额记录。完成一笔订单支付后，这里会显示成交趋势。
          </p>
        </div>

        <!-- 订单状态分布 -->
        <div class="panel">
          <div class="panel__head">
            <h3>订单状态分布</h3>
          </div>
          <div class="status-list">
            <div v-for="s in statusList" :key="s.key" class="status-row">
              <span class="status-row__dot" :style="{ background: s.color }"></span>
              <span class="status-row__name">{{ s.label }}</span>
              <span class="status-row__count">{{ s.count }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 热销榜 -->
      <div class="panel">
        <div class="panel__head">
          <h3>热销商品 TOP 5</h3>
        </div>
        <table v-if="data.topProducts.length">
          <thead>
            <tr>
              <th style="width: 60px">排名</th>
              <th>商品</th>
              <th style="width: 120px">销量</th>
              <th style="width: 160px">销售额</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(p, idx) in data.topProducts" :key="p.name">
              <td>
                <span class="rank" :class="{ 'rank--top': idx < 3 }">{{ idx + 1 }}</span>
              </td>
              <td>{{ p.name }}</td>
              <td>{{ p.qty }} 件</td>
              <td>¥{{ yuan(p.amount) }}</td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty">暂无销售数据</div>
      </div>
    </template>

    <div v-else class="empty">数据加载失败</div>
  </div>
</template>

<script>
import { ref, computed, onMounted } from 'vue';
import { adminApi, yuan } from '../api.js';
import { showError } from '../toast.js';

const STATUS = [
  { key: 'pending', label: '待支付', color: '#f59e0b' },
  { key: 'paid', label: '待发货', color: '#0ea5e9' },
  { key: 'shipped', label: '待收货', color: '#8b5cf6' },
  { key: 'completed', label: '已完成', color: '#10b981' },
  { key: 'cancelled', label: '已取消', color: '#94a3b8' },
];

export default {
  setup() {
    const data = ref(null);
    const loading = ref(true);

    async function load() {
      loading.value = true;
      try {
        data.value = await adminApi.dashboard();
      } catch (e) {
        showError(e);
      } finally {
        loading.value = false;
      }
    }

    const maxGmv = computed(() => Math.max(1, ...(data.value?.trend || []).map((d) => d.gmv)));

    // 近 7 日所有日期成交额都为 0 时，图表只剩一条基线，需要给用户明确说明
    const hasNoRevenue = computed(() => {
      const trend = data.value?.trend || [];
      return trend.length > 0 && trend.every((d) => !d.gmv);
    });

    function barHeight(gmv) {
      const ratio = gmv / maxGmv.value;
      return `${Math.max(2, ratio * 100)}%`;
    }

    const statusList = computed(() => {
      const buckets = data.value?.statusBuckets || {};
      return STATUS.map((s) => ({ ...s, count: buckets[s.key] || 0 }));
    });

    onMounted(load);

    return { data, loading, yuan, barHeight, statusList, hasNoRevenue, load };
  },
};
</script>

<style scoped>
.cards {
  display: grid;
  /* 指标卡固定四列，宽屏 7 张排成 4+3，窄屏自动降为两列 */
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
  margin-bottom: 22px;
}

@media (max-width: 1180px) {
  .cards {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 720px) {
  .cards {
    grid-template-columns: 1fr;
  }
}

.card {
  padding: 18px 20px;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
}

.card--primary {
  background: linear-gradient(135deg, #0284c7, #0369a1);
  color: #fff;
}

.card--primary .card__label,
.card--primary .card__foot {
  color: rgba(255, 255, 255, 0.82);
}

.card--warn {
  border-left: 3px solid var(--warn);
}

.card--danger {
  border-left: 3px solid var(--danger);
}

.card__label {
  font-size: 12.5px;
  color: var(--muted);
}

.card__value {
  margin-top: 8px;
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.5px;
}

.card__foot {
  margin-top: 6px;
  font-size: 11.5px;
  color: #94a3b8;
}

.grid2 {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
  gap: 16px;
  margin-bottom: 22px;
}

@media (max-width: 980px) {
  .grid2 {
    grid-template-columns: 1fr;
  }
}

.panel {
  padding: 20px;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
  margin-bottom: 22px;
}

.panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 18px;
}

.panel__head h3 {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
}

.bars {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  height: 200px;
}

.chart-hint {
  margin: 16px 0 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: #f8fafc;
  font-size: 12.5px;
  color: var(--muted);
}

.bar-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 100%;
}

.bar-item__track {
  flex: 1;
  width: 100%;
  display: flex;
  align-items: flex-end;
  background: #f8fafc;
  border-radius: 5px;
  overflow: hidden;
}

.bar-item__fill {
  width: 100%;
  background: linear-gradient(180deg, #38bdf8, #0284c7);
  border-radius: 5px 5px 0 0;
  transition: height 0.4s;
}

.bar-item__value {
  margin-top: 6px;
  font-size: 10.5px;
  color: var(--muted);
  height: 14px;
}

.bar-item__label {
  font-size: 11px;
  color: #94a3b8;
}

.status-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.status-row {
  display: flex;
  align-items: center;
  font-size: 13px;
}

.status-row__dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  margin-right: 10px;
}

.status-row__name {
  flex: 1;
  color: var(--muted);
}

.status-row__count {
  font-weight: 700;
  font-size: 15px;
}

.rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  background: #f1f5f9;
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
}

.rank--top {
  background: #e0f2fe;
  color: #0369a1;
}
</style>
