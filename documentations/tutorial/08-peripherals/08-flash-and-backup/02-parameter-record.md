---
title: 参数块怎样做到掉电可恢复
description: 把参数写进 Flash 的时候掉电，页里会留下什么，记录头、序号、校验和提交标记怎样安排，上电时才认得出哪一条是完整的。
chapter: 8
order: 2
tags:
  - blue-pill
  - flash
difficulty: intermediate
---

# 参数块怎样做到掉电可恢复

上一页[解锁、页擦除与半字编程](./01-flash-programming)咱们走完了擦写的顺序，擦除是把一整页 1024 个字节统统抹成擦除态的样子，写入的一次只碰半个字。本页要回答的问题跟着就来：咱们正往 Flash 里写参数的时候电源没了，等上电了，程序怎么认得出页里哪段是完整的记录、哪段是写坏了的半截。本章是选读的内容，您可以跳过它，跳过不影响后面必读的内容。

咱们把掉电那一刻发生的事摆到桌面上。为什么 Flash 能当参数的家，内存系统一章讲 Flash 地形的那一页[Flash 的地形](../../03-memory/03-memory-physics/01-flash-terrain)当时留过话，说写的活儿全在烧录和未来的参数存储里，这一页咱们就兑那句话。页擦除的工夫是 20 到 40 毫秒，编程一次的工夫是 52.5 微秒上下，两段时间都由芯片自己的电荷泵慢慢干活，CPU 就只能等着了，这件事咱们催不动它。假如咱们写一条记录要四步（咱们排的是载荷、序号和长度、校验和、提交标记），写完第二步电源没了，页里留下的就是：头两步的数据在，第三步的位置还是擦除态 0xFFFF，后面的步骤根本没影。Flash 的编程只能把 1 改成 0，只有擦除才带把位还回 1 的本事，这一点咱们在上一页提过，现在它成了掉电恢复的根基：页里的每个半字，要么是擦除态 0xFFFF，要么是咱们某一步写进去的值，不会出现别的形态。

## 记录格式：头、载荷、提交标记，标记最后写

怎么安排格式，上电时才认得出完整的一条，笔者在本课给一种做法（做法其实很多，笔者挑的是其中一种），思路是这样的：给每条记录配一个头，头里放好的是序号、长度和校验，记录的末尾留一个提交标记，标记由最后的一步来写。咱们的布局如下：

| 半字下标（相对记录头） | 内容 | 由哪一步写 |
| --- | --- | --- |
| 0 | 序号，从 1 起，每写一条加 1 | 第 2 步 |
| 1 | 载荷长度，单位是半字 | 第 2 步 |
| 2 | 校验和 CRC16，盖住序号、长度和载荷 | 第 3 步 |
| 3 到 3+n-1 | 载荷，咱们要存的参数 | 第 1 步 |
| 3+n | 提交标记 0xA55C | 第 4 步，最后落笔 |

咱们在程序里这么定写入的顺序：载荷由第 1 步写进去，序号和长度由第 2 步补上了，校验和由第 3 步算好了再写，提交标记交给最后的第 4 步收尾。顺序之所以重要，是因为上电恢复认的就是末尾的标记：标记在，说明前面的载荷和校验都写完了。标记不在的话，记录不管写到了哪一步，一律当作没写过的东西。校验和用的是 CRC16（一种校验算法：它把序号、长度、载荷按固定的算法揉出一个数，咱们写记录的时候把它一起写进页里，读回来的时候重算一遍，对不上就是内容变了），它盖住的是整条记录，是第二道的检查，防的是掉电之外的意外（位翻转、地址写串了）。两个检查各管一头：标记管的是写没写完，校验管的是写没写对。

```mermaid
flowchart TD
    A[上电，咱们从页首开始扫描] --> B{当前这条记录的<br/>提交标记在尾部吗}
    B -- 不在 --> C[停住，咱们记下空地的下标]
    B -- 在 --> D{CRC 对得上吗，咱们算一遍}
    D -- 对不上 --> C
    D -- 对得上 --> E[记录有效，咱们往后挪一条]
    E --> B
    C --> F[空地之前的最后一条<br/>就是您要的当前参数]
```

## 电脑上跑通：与硬件无关的记录模块

格式的逻辑跟芯片没关系，咱们在电脑上写了一份与硬件无关的模块，把 Flash 换成一个半字数组就成了，只许 1 改成 0 的约束和擦除态 0xFFFF 的约定，咱们留在读写钩子里。等换到真芯片的时候，整页擦、写半字、读半字的三个钩子（`pref_page_erase`、`pref_write_half`、`pref_read_half`）换成上一页的页擦除和半字编程，其余的代码不动。完整的源码放在仓库 `.dsh/rewrite/scratch/02-parameter-record/` 下面，这里挑跟掉电恢复直接相关的三段给您看。

写入的顺序，就是上一节表格的代码版，咱们贴出来给您看：

```c
int pref_save(const uint16_t *payload, size_t n)
{
    if (pref_free + HDR_HALFS + n + 1 >= PREF_PAGE_HALFS) return -1;
    size_t s = pref_free;
    for (size_t i = 0; i < n; i++)                    /* 第 1 步：载荷 */
        if (pref_write_half(pref_pg, s + HDR_HALFS + i, payload[i])) return -1;
    uint16_t buf[PREF_MAX_PAYLOAD + HDR_HALFS];
    buf[0] = seq_next;                                /* 序号接着上一条数 */
    buf[1] = (uint16_t)n;
    memcpy(&buf[2], payload, n * sizeof(uint16_t));
    if (pref_write_half(pref_pg, s,     buf[0])) return -1;   /* 第 2 步 */
    if (pref_write_half(pref_pg, s + 1, buf[1])) return -1;
    if (pref_write_half(pref_pg, s + 2, crc16(buf, n + 2))) return -1;   /* 第 3 步 */
    if (pref_write_half(pref_pg, s + HDR_HALFS + n, PREF_MAGIC)) return -1;   /* 第 4 步 */
    pref_free = s + HDR_HALFS + n + 1;
    return 0;
}
```

上电恢复的扫描，照着上面的流程图走一遍就行。扫描的起点是页首，咱们一条条验标记和校验，验不过的位置就是空地，空地的下标存起来当下次写入的起点，空地之前的最后一条有效记录就是当前参数：

```c
void pref_init(struct pref_page *pg)
{
    pref_pg = pg;
    size_t pos = 0, total, last_seq = 0;
    while (record_valid(pos, &total)) {          /* 一条条验，验不过就停 */
        last_seq = pref_read_half(pref_pg, pos);
        pos += total;
    }
    pref_free = pos;                             /* 停在哪，哪就是空地 */
    seq_next = (uint16_t)(last_seq + 1);         /* 序号接着数，掉电也连续 */
}
```

判定规则的本体住在 `record_valid` 函数里，咱们把它也贴出来给您看。它读头里的长度，长度不合法的直接不认，再看的是提交标记在不在尾部，最后算的是校验和：

```c
static int record_valid(size_t start, size_t *total_halfs)
{
    uint16_t seq  = pref_read_half(pref_pg, start);
    uint16_t plen = pref_read_half(pref_pg, start + 1);
    uint16_t crc  = pref_read_half(pref_pg, start + 2);
    if (plen == 0 || plen > PREF_MAX_PAYLOAD) return 0;
    if (start + HDR_HALFS + plen >= PREF_PAGE_HALFS) return 0;
    if (pref_read_half(pref_pg, start + HDR_HALFS + plen) != PREF_MAGIC)
        return 0;                     /* 提交标记不在尾部，说明这条没写完 */
    uint16_t buf[PREF_MAX_PAYLOAD + HDR_HALFS];
    buf[0] = seq; buf[1] = plen;
    for (size_t i = 0; i < plen; i++)
        buf[2 + i] = pref_read_half(pref_pg, start + HDR_HALFS + i);
    if (crc16(buf, plen + 2) != crc) return 0;
    *total_halfs = HDR_HALFS + plen + 1;
    return 1;
}
```

## 掉电场景逐个演

测试程序把六种时刻直接演了出来，掉电的效果是咱们拿手改模拟页里的半字仿出来的：该写没写的半字保持 0xFFFF，等于咱们把那一步省了。系统 gcc 编译运行的命令和输出，咱们原样贴：

```bash
cd .dsh/rewrite/scratch/02-parameter-record
gcc -Wall -Wextra -O2 -std=c11 pref_store.c test_pref_store.c -o test_pref_store
./test_pref_store
```

```output
[场景 0] 刚擦完一页就上电
    恢复结果：读不到（一条完整记录都没有，读参数失败）
    空地下标 pref_free=0

[场景 1] 正常写一条记录再上电
    pref_save 返回 0
    恢复结果：成功，读到 1234 5678
    空地下标 pref_free=6
    半字 0x000..0x006: 0001 0002 1077 1234 5678 A55C FFFF

[场景 2] 第二条记录写到一半掉电：载荷只写进 1 个半字
    恢复结果：成功，读到 1234 5678（还是第一条的值）
    空地回到 pref_free=6
    半字 0x005..0x00B: A55C FFFF FFFF FFFF AABB FFFF FFFF

[场景 3] 第二条记录全写完，CRC 槽和提交标记都还空着就掉电
    恢复结果：成功，读到 1234 5678（标记不在，照样不认）
    空地回到 pref_free=6

[场景 4] 想把序号改成别的值看看：往写过的半字再写一次
    pref_write_half 返回 -1（Flash 只许把 1 改成 0，写过的槽位拒不重写）

[场景 5] 把 CRC 和提交标记补齐，这条记录当场成为当前值
    恢复结果：成功，读到 AABB CCDD
    空地下标 pref_free=12
```

咱们带着您把输出走一遍。场景 1 是咱们的基线，一条记录占 6 个半字（咱们算的头 3 个、载荷 2 个、标记 1 个），空地从 0 走到了 6。场景 2 是最典型的掉电：第二条只写进了半个载荷，咱们对着输出数一数就清楚了，写入的顺序里载荷打头（咱们第 1 步才写到一半），所以 0x009 反而是写过的（载荷的头一个半字 AABB），0x006 到 0x008 的头槽位和 0x00A 往后就全是 0xFFFF，扫描走到 6 就验不过了，空地退回 6，读参数读到的是第一条的旧值。旧的参数一点没伤，这是追加式写法的好处，掉电永远不会破坏已经提交的记录，损失最多是这一次的新参数没存上。

场景 3 就更有意思了：掉电发生在最后两步之前，载荷、序号、长度都已经落在页里了，咱们扫描到这里照样不肯认。为什么不肯认？标记还没落笔。标记到底有多重要的问题，咱们拿场景 4 和 5 连起来回答：把 CRC 和标记补上，同一条记录当场复活了，参数就从 1234 5678 翻成了 AABB CCDD，空地也走到了 12。中间还夹了个插曲，往写过的序号槽再写一次，模块返回了 -1，Flash 只许把 1 改成 0 的限制在这里生效了，PM0075 写得很明确：编程之前目标地址必须已经是 0xFFFF 的擦除态，不然的话编程被跳过了，报出的是编程错误 PGERR<RefLink id="1" preview="PM0075 Rev 2, 2.3.3 节，PGERR 位说明" />。

::: tip
序号在咱们这套格式里其实不参与恢复判定（恢复靠的是位置：空地之前最后一条），那为什么要它？它是留给您往后扩展的：比如以后换成两页轮流写，恢复的时候就得靠序号比出哪页更新。单页的版本里，它当记录的档案号用。
:::

## 搬到 Cortex-M3 编一遍

模块在电脑上跑通了，还得确认它在 Cortex-M3 的编译目标下也能过。咱们用黄金模板工程同一套 arm-none-eabi-gcc，按 Cortex-M3 的 Thumb 指令集编译成目标文件，咱们只编不链接、不烧录：

```bash
cd .dsh/rewrite/scratch/02-parameter-record
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -c -O2 -Wall -std=c11 \
    pref_store.c -o pref_store_m3.o
arm-none-eabi-size pref_store_m3.o
```

```output
   text	   data	    bss	    dec	    hex	filename
    772	      0	     10	    782	    30e	pref_store_m3.o
```

772 字节的代码，10 字节的可写数据，全是格式判定和 CRC 计算的活，没有用到任何 C 标准库之外的依赖。测试程序里的几个 `printf` 在板子上没有对应的输出，它们只在电脑上跑得了，这也是咱们把硬件钩子收进三个函数的原因：模块本体可以搬到真芯片，测试壳留在电脑上就好了。

## 一种做法没管的事

一页有 1024 字节的地盘，一条记录连头带标记最少要占 4 个半字（载荷只装 1 个半字的时候），按本页演示的 2 个半字载荷算是每条 6 个半字，咱们照这么算下来一页能攒 85 条。可页总有写满的一天，写满了就得整页擦，擦之前咱们把最后一条记录搬到新页，擦完了再搬回来。搬家的那几毫秒里掉电，又是一个新的掉电窗口，两页轮流写的方案（A 页写满换 B 页）能把窗口收窄，这些是本课没有展开的部分，您真要做参数存储，得在两页的方案上把恢复逻辑再推一遍。

还有一件事咱们没做：真芯片上的时序跟模拟数组不一样。半字编程期间 CPU 会被暂停等着（PM0075 写明 BSY 期间发起的读写会停住等它），页擦除的 20 到 40 毫秒里 CPU 也动不了，这些在电脑的模拟里体验不到，得在真的板子上才感受得到。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读 Flash 半字的读数就行）。
要观察什么：咱们把参数页（比如页 63，0x0800FC00 起）整页擦除过了之后，用调试器把这一页的前 16 个半字读出来看。
预期现象：咱们读到的应当全是 0xFFFF，也就是擦得干干净净的擦除态，然后咱们手工往页首写一个半字 0x1234，咱们再读一遍，应当看到页首变成了 0x1234，而第二个半字还是 0xFFFF。
手册依据：PM0075 Rev 2 的 2.3.3 节，编程之前目标地址必须是 0xFFFF，编程是按半字进行的。
记录：笔者还没在开发板上验证过，留一份空的模板在里头，等笔者以后填。
:::

参数在 Flash 里能自愈了，可有些配置是 Flash 伺候不了的，比如掉电时还得活着走的时钟计数值。下一页咱们去看主 Flash 旁边的另一块小地界：备份寄存器，顺带把 RTC 一起认了，收在[备份寄存器与 RTC](./03-backup-registers-and-rtc)的那一页里。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="PM0075: STM32F10xxx embedded Flash programming manual"
    publisher="ST"
    year="2012"
    chapter="2.3.3, 2.3.4"
    quotes="The main Flash memory can be programmed 16 bits at a time || Set by hardware when an address to be programmed contains a value different from '0xFFFF' before programming || If a read/write operation is initiated during programming, (BSY bit set), the CPU stalls until the ongoing main Flash memory programming is over"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="STM32F103x8/B datasheet (DS5319)"
    publisher="ST"
    year="2025"
    chapter="5.3.9 Memory characteristics（Table 28）"
    quotes="tERASE: Page (1 KB) erase time, 20 to 40 ms || tprog: 16-bit programming time, typ 52.5 µs"
  />
</ReferenceCard>
